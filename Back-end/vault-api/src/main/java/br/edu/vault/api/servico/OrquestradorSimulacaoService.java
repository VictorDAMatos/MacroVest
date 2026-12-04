package br.edu.vault.api.servico;

import org.springframework.dao.DataIntegrityViolationException;
import br.edu.vault.api.clientes.ClienteSimulador;
import br.edu.vault.api.clientes.FonteEventosHttp;
import br.edu.vault.api.clientes.FonteInflacaoHttp;
import br.edu.vault.api.dominio.PerfilEntity;
import br.edu.vault.api.dominio.SimulacaoEntity;
import br.edu.vault.api.dto.*;
import br.edu.vault.api.repositorio.PerfilRepository;
import br.edu.vault.api.repositorio.SimulacaoRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class OrquestradorSimulacaoService {

    private final PerfilRepository perfilRepository;
    private final SimulacaoRepository simulacaoRepository;
    private final PerfilService perfilService;
    private final FonteInflacaoHttp fonteInflacaoHttp;
    private final FonteEventosHttp fonteEventosHttp;
    private final ClienteSimulador clienteSimulador;
    private final ObjectMapper objectMapper;

    public SimulacaoResponseDTO buscarPorId(Long simulacaoId) {
        SimulacaoEntity entity = simulacaoRepository.findById(simulacaoId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Simulação não encontrada com ID: " + simulacaoId));

        return converterParaDTO(entity);
    }

    public SimulacaoResponseDTO converterParaDTO(SimulacaoEntity entity) {
        try {
            List<ResultadoMensalDTO> evolucao = objectMapper.readValue(
                    entity.getEvolucaoMensalJson(),
                    new com.fasterxml.jackson.core.type.TypeReference<>() {}
            );

            return new SimulacaoResponseDTO(
                    entity.getId(),
                    entity.getPerfil().getId(),
                    entity.getPoliticaAplicada(),
                    entity.getMesesSobrevivencia(),
                    entity.getDiasAdicionais(),
                    entity.isHouveTimeoutDados(),
                    entity.getTempoProcessamentoMs(),
                    evolucao,
                    lerAvisos(entity.getAvisosJson())
            );
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Erro ao desserializar evolução mensal da simulação ID: " + entity.getId(), e);
        }
    }

    // Simulações gravadas antes desta coluna existir não têm avisos
    private List<String> lerAvisos(String json) throws JsonProcessingException {
        if (json == null) {
            return List.of();
        }
        return objectMapper.readValue(json, new com.fasterxml.jackson.core.type.TypeReference<>() {});
    }

    public SimulacaoResponseDTO executarSimulacao(
            Long perfilId,
            String tipoPolitica,
            boolean incluirEventos,
            String idempotencyKey
    ) {
        long inicioTotalNs = System.nanoTime();

        // 1. Busca o perfil financeiro no MySQL
        PerfilEntity perfilEntity = perfilRepository.findById(perfilId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Perfil não encontrado: " + perfilId));
        PerfilDTO perfilDTO = perfilService.converterParaDTO(perfilEntity);

        // 2. Busca inflação e eventos em paralelo. Retry, Circuit Breaker e Fallback ficam nas fontes;
        //    o orTimeout é só a rede de segurança global.
        CompletableFuture<InflacaoDTO> futureInflacao = CompletableFuture
                .supplyAsync(fonteInflacaoHttp::obterDados)
                .orTimeout(3500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> new InflacaoDTO("FALLBACK_TIMEOUT_GLOBAL", 0.0040, List.of(), true));

        CompletableFuture<EventosResultado> futureEventos = incluirEventos
                ? CompletableFuture.supplyAsync(fonteEventosHttp::obterDados)
                .orTimeout(3500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> new EventosResultado(List.of(), true))
                : CompletableFuture.completedFuture(new EventosResultado(List.of(), false));

        InflacaoDTO inflacao = futureInflacao.join();
        EventosResultado resultadoEventos = futureEventos.join();
        List<EventoInesperadoDTO> eventos = resultadoEventos.eventos();

        // Registra no relatório o que foi substituído por valor padrão
        List<String> avisos = new ArrayList<>();
        if (inflacao.fallbackAplicado()) {
            avisos.add("Inflação indisponível no vault-dados: usada a taxa padrão de 0,40% ao mês.");
        }
        if (resultadoEventos.fallbackAplicado()) {
            avisos.add("Eventos indisponíveis no vault-dados: simulação feita sem eventos inesperados.");
        }
        boolean dadosDegradados = !avisos.isEmpty();

        // 3. Envia os dados consolidados para o motor matemático (vault-simulador)
        CalculoRequestDTO calculoRequest = new CalculoRequestDTO(
                perfilDTO,
                tipoPolitica,
                inflacao,
                eventos
        );

        SimulacaoResponseDTO respostaMotor = clienteSimulador.calcular(calculoRequest);

        long tempoTotalMs = (System.nanoTime() - inicioTotalNs) / 1_000_000L;

        // 4. Persiste a simulação no MySQL com proteção contra corrida simultânea na chave
        try {
            SimulacaoEntity simulacaoSalva = salvarSimulacao(
                    perfilEntity,
                    respostaMotor,
                    (idempotencyKey != null && !idempotencyKey.isBlank()) ? idempotencyKey.trim() : null,
                    tempoTotalMs,
                    dadosDegradados,
                    avisos
            );

            return new SimulacaoResponseDTO(
                    simulacaoSalva.getId(),
                    perfilEntity.getId(),
                    respostaMotor.politicaAplicada(),
                    respostaMotor.mesesSobrevivencia(),
                    respostaMotor.diasAdicionais(),
                    dadosDegradados,
                    tempoTotalMs,
                    respostaMotor.evolucaoMensal(),
                    avisos
            );
        } catch (DataIntegrityViolationException ex) {
            log.warn("[IDEMPOTENCIA] Concorrência simultânea detectada para chave '{}'. Recuperando registro vencedor.", idempotencyKey);
            return simulacaoRepository.findByIdempotencyKey(idempotencyKey.trim())
                    .map(this::converterParaDTO)
                    .orElseThrow(() -> ex);
        }

    }

    private SimulacaoEntity salvarSimulacao(
            PerfilEntity perfil,
            SimulacaoResponseDTO resposta,
            String idempotencyKey,
            long tempoTotalMs,
            boolean dadosDegradados,
            List<String> avisos
    ) {
        try {
            String evolucaoJson = objectMapper.writeValueAsString(resposta.evolucaoMensal());

            SimulacaoEntity entity = SimulacaoEntity.builder()
                    .idempotencyKey(idempotencyKey)
                    .perfil(perfil)
                    .politicaAplicada(resposta.politicaAplicada())
                    .mesesSobrevivencia(resposta.mesesSobrevivencia())
                    .diasAdicionais(resposta.diasAdicionais())
                    .houveTimeoutDados(dadosDegradados)
                    .avisosJson(objectMapper.writeValueAsString(avisos))
                    .tempoProcessamentoMs(tempoTotalMs)
                    .evolucaoMensalJson(evolucaoJson)
                    .build();

            return simulacaoRepository.save(entity);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Erro ao serializar evolução mensal da simulação", e);
        }

    }
}