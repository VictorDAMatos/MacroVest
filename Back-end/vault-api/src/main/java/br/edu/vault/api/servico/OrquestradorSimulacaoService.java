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
            List<EventoInesperadoDTO> eventos = entity.getEventosJson() == null
                    ? List.of()
                    : objectMapper.readValue(entity.getEventosJson(), new com.fasterxml.jackson.core.type.TypeReference<>() {});

            return new SimulacaoResponseDTO(
                    entity.getId(), entity.getPerfil().getId(), entity.getPoliticaAplicada(),
                    entity.getMesesSobrevivencia(), entity.getDiasAdicionais(), entity.isHouveTimeoutDados(),
                    entity.getTempoProcessamentoMs(), evolucao, lerAvisos(entity.getAvisosJson()),
                    eventos, entity.getCenarioAplicado()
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
            String tipoCenario,
            String idempotencyKey
    ) {
        long inicioTotalNs = System.nanoTime();

        // 1. Busca o perfil financeiro no MySQL
        PerfilEntity perfilEntity = perfilRepository.findById(perfilId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Perfil não encontrado: " + perfilId));
        PerfilDTO perfilDTO = perfilService.converterParaDTO(perfilEntity);

        // 2. Busca inflação e eventos em paralelo. Retry, Circuit Breaker e Fallback ficam nas fontes;
        //    o orTimeout é só a rede de segurança global.
        boolean forcarInflacaoPadrao = "INFLACAO_INDISPONIVEL".equalsIgnoreCase(tipoCenario)
                || "INFLATION-UNAVAILABLE".equalsIgnoreCase(tipoCenario);
        CompletableFuture<InflacaoDTO> futureInflacao = forcarInflacaoPadrao
                ? CompletableFuture.completedFuture(new InflacaoDTO("CENARIO_INFLACAO_INDISPONIVEL", 0.0040, List.of(), true))
                : CompletableFuture.supplyAsync(fonteInflacaoHttp::obterDados)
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
        if (perfilDTO.detalhamentoCenario() == null
                && !"PADRAO".equalsIgnoreCase(tipoPolitica)) {
            avisos.add("Este perfil foi cadastrado sem a classificação de despesas essenciais e não essenciais. A política usa a regra de compatibilidade para perfis antigos; cadastre novamente o perfil para obter o detalhamento completo.");
        }
        if (perfilDTO.detalhamentoCenario() == null
                && ("DESVALORIZACAO_MOEDA".equalsIgnoreCase(tipoCenario)
                || "CURRENCY-DEVALUATION".equalsIgnoreCase(tipoCenario))) {
            avisos.add("Este perfil não contém detalhamento por categoria. A desvalorização usa a sensibilidade padrão de 30% das despesas; cadastre novamente o perfil para aplicar a sensibilidade de cada categoria.");
        }
        if (perfilDTO.detalhamentoCenario() == null
                && ("DESASTRE_NATURAL".equalsIgnoreCase(tipoCenario)
                || "NATURAL-DISASTER".equalsIgnoreCase(tipoCenario))) {
            avisos.add("Este perfil não contém despesas de moradia classificadas. O custo temporário usa o piso de 25% das saídas mensais.");
        }
        // 3. Envia os dados consolidados para o motor matemático (vault-simulador)
        CalculoRequestDTO calculoRequest = new CalculoRequestDTO(
                perfilDTO,
                tipoPolitica,
                inflacao,
                eventos,
                tipoCenario
        );

        SimulacaoResponseDTO respostaMotorBruta = clienteSimulador.calcular(calculoRequest);
        List<ResultadoMensalDTO> evolucaoMotor = respostaMotorBruta.evolucaoMensal() == null
                ? List.of() : respostaMotorBruta.evolucaoMensal();
        List<EventoInesperadoDTO> eventosMotor = respostaMotorBruta.eventosConsiderados() == null
                ? eventos : respostaMotorBruta.eventosConsiderados();
        String cenarioMotor = respostaMotorBruta.cenarioAplicado() == null
                ? tipoCenario : respostaMotorBruta.cenarioAplicado();
        SimulacaoResponseDTO respostaMotor = new SimulacaoResponseDTO(
                respostaMotorBruta.simulacaoId(), respostaMotorBruta.perfilId(),
                respostaMotorBruta.politicaAplicada(), respostaMotorBruta.mesesSobrevivencia(),
                respostaMotorBruta.diasAdicionais(), respostaMotorBruta.houveTimeoutDados(),
                respostaMotorBruta.tempoProcessamentoMs(), evolucaoMotor, avisos, eventosMotor, cenarioMotor
        );
        boolean houveTimeoutDados = respostaMotor.houveTimeoutDados() || resultadoEventos.fallbackAplicado();

        long tempoTotalMs = (System.nanoTime() - inicioTotalNs) / 1_000_000L;

        // 4. Persiste a simulação no MySQL com proteção contra corrida simultânea na chave
        try {
            SimulacaoEntity simulacaoSalva = salvarSimulacao(
                    perfilEntity,
                    respostaMotor,
                    (idempotencyKey != null && !idempotencyKey.isBlank()) ? idempotencyKey.trim() : null,
                    tempoTotalMs,
                    houveTimeoutDados,
                    avisos
            );

            return new SimulacaoResponseDTO(
                    simulacaoSalva.getId(),
                    perfilEntity.getId(),
                    respostaMotor.politicaAplicada(),
                    respostaMotor.mesesSobrevivencia(),
                    respostaMotor.diasAdicionais(),
                    houveTimeoutDados,
                    tempoTotalMs,
                    respostaMotor.evolucaoMensal(),
                    avisos,
                    respostaMotor.eventosConsiderados(),
                    respostaMotor.cenarioAplicado()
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
            boolean houveTimeoutDados,
            List<String> avisos
    ) {
        try {
            String evolucaoJson = objectMapper.writeValueAsString(resposta.evolucaoMensal());
            String eventosJson = objectMapper.writeValueAsString(resposta.eventosConsiderados());

            SimulacaoEntity entity = SimulacaoEntity.builder()
                    .idempotencyKey(idempotencyKey)
                    .perfil(perfil)
                    .politicaAplicada(resposta.politicaAplicada())
                    .cenarioAplicado(resposta.cenarioAplicado())
                    .mesesSobrevivencia(resposta.mesesSobrevivencia())
                    .diasAdicionais(resposta.diasAdicionais())
                    .houveTimeoutDados(houveTimeoutDados)
                    .avisosJson(objectMapper.writeValueAsString(avisos))
                    .eventosJson(eventosJson)
                    .tempoProcessamentoMs(tempoTotalMs)
                    .evolucaoMensalJson(evolucaoJson)
                    .build();

            return simulacaoRepository.save(entity);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Erro ao serializar evolução mensal da simulação", e);
        }

    }
}