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

    public ComparacaoPoliticasResponseDTO compararPoliticas(Long perfilId, boolean incluirEventos) {
        long inicioTotalNs = System.nanoTime();

        PerfilEntity perfilEntity = perfilRepository.findById(perfilId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Perfil não encontrado: " + perfilId));
        PerfilDTO perfilDTO = perfilService.converterParaDTO(perfilEntity);

        java.util.concurrent.atomic.AtomicBoolean falhaNosDados = new java.util.concurrent.atomic.AtomicBoolean(false);

        CompletableFuture<InflacaoDTO> futureInflacao = CompletableFuture
                .supplyAsync(fonteInflacaoHttp::obterDados)
                .orTimeout(3500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> {
                    falhaNosDados.set(true);
                    return new InflacaoDTO("FALLBACK_TIMEOUT_GLOBAL", 0.0040, List.of(), true);
                });

        CompletableFuture<List<EventoInesperadoDTO>> futureEventos = incluirEventos
                ? CompletableFuture.supplyAsync(fonteEventosHttp::obterDados)
                .orTimeout(3500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> {
                    falhaNosDados.set(true);
                    return List.of();
                })
                : CompletableFuture.completedFuture(List.of());

        CompletableFuture.allOf(futureInflacao, futureEventos).join();

        InflacaoDTO inflacao = futureInflacao.join();
        List<EventoInesperadoDTO> eventos = futureEventos.join();

        if (inflacao.fallbackAplicado()) {
            falhaNosDados.set(true);
        }

        CompletableFuture<SimulacaoResponseDTO> futurePadrao = CompletableFuture.supplyAsync(() ->
                clienteSimulador.calcular(new CalculoRequestDTO(perfilDTO, "PADRAO", inflacao, eventos)));

        CompletableFuture<SimulacaoResponseDTO> futureEconomica = CompletableFuture.supplyAsync(() ->
                clienteSimulador.calcular(new CalculoRequestDTO(perfilDTO, "ECONOMICA", inflacao, eventos)));

        CompletableFuture<SimulacaoResponseDTO> futureEmergencia = CompletableFuture.supplyAsync(() ->
                clienteSimulador.calcular(new CalculoRequestDTO(perfilDTO, "EMERGENCIA", inflacao, eventos)));

        CompletableFuture.allOf(futurePadrao, futureEconomica, futureEmergencia).join();

        SimulacaoResponseDTO resPadrao = futurePadrao.join();
        SimulacaoResponseDTO resEconomica = futureEconomica.join();
        SimulacaoResponseDTO resEmergencia = futureEmergencia.join();

        int diasPadrao = (resPadrao.mesesSobrevivencia() * 30) + resPadrao.diasAdicionais();
        int diasEconomica = (resEconomica.mesesSobrevivencia() * 30) + resEconomica.diasAdicionais();
        int diasEmergencia = (resEmergencia.mesesSobrevivencia() * 30) + resEmergencia.diasAdicionais();

        long tempoTotalMs = (System.nanoTime() - inicioTotalNs) / 1_000_000L;

        return new ComparacaoPoliticasResponseDTO(
                perfilId,
                falhaNosDados.get(),
                tempoTotalMs,
                eventos,
                resPadrao,
                resEconomica,
                resEmergencia,
                diasEconomica - diasPadrao,
                diasEmergencia - diasPadrao
        );
    }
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
                    evolucao
            );
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Erro ao desserializar evolução mensal da simulação ID: " + entity.getId(), e);
        }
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

        /*// 2. Dispara chamadas paralelas ao vault-dados com CompletableFuture + Timeout
        CompletableFuture<InflacaoDTO> futureInflacao = CompletableFuture
                .supplyAsync(fonteInflacaoHttp::obterDados)
                .orTimeout(2500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> {
                    log.warn("[FALLBACK] Falha/Timeout ao buscar inflação no vault-dados: {}", ex.getMessage());
                    return new InflacaoDTO("FALLBACK_PADRAO", 0.0040, List.of(), true);
                });

        CompletableFuture<List<EventoInesperadoDTO>> futureEventos = incluirEventos
                ? CompletableFuture.supplyAsync(fonteEventosHttp::obterDados)
                .orTimeout(2500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> {
                    log.warn("[FALLBACK] Falha/Timeout ao buscar eventos no vault-dados: {}", ex.getMessage());
                    return List.of();
                })
                : CompletableFuture.completedFuture(List.of());

        // Aguarda ambas as tarefas assíncronas concluírem simultaneamente
        CompletableFuture.allOf(futureInflacao, futureEventos).join();

        InflacaoDTO inflacao = futureInflacao.join();
        List<EventoInesperadoDTO> eventos = futureEventos.join();*/
        java.util.concurrent.atomic.AtomicBoolean falhaNosDados = new java.util.concurrent.atomic.AtomicBoolean(false);

        // 2. Dispara chamadas paralelas ao vault-dados (protegidas pelo Resilience4j)
        CompletableFuture<InflacaoDTO> futureInflacao = CompletableFuture
                .supplyAsync(fonteInflacaoHttp::obterDados)
                .orTimeout(3500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> {
                    falhaNosDados.set(true);
                    return new InflacaoDTO("FALLBACK_TIMEOUT_GLOBAL", 0.0040, List.of(), true);
                });

        CompletableFuture<List<EventoInesperadoDTO>> futureEventos = incluirEventos
                ? CompletableFuture.supplyAsync(fonteEventosHttp::obterDados)
                .orTimeout(3500, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> {
                    falhaNosDados.set(true);
                    return List.of();

                })
                : CompletableFuture.completedFuture(List.of());

        CompletableFuture.allOf(futureInflacao, futureEventos).join();

        InflacaoDTO inflacao = futureInflacao.join();
        List<EventoInesperadoDTO> eventos = futureEventos.join();

        if (inflacao.fallbackAplicado()) {
            falhaNosDados.set(true);
        }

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
                    tempoTotalMs
            );

            return new SimulacaoResponseDTO(
                    simulacaoSalva.getId(),
                    perfilEntity.getId(),
                    respostaMotor.politicaAplicada(),
                    respostaMotor.mesesSobrevivencia(),
                    respostaMotor.diasAdicionais(),
                    respostaMotor.houveTimeoutDados(),
                    tempoTotalMs,
                    respostaMotor.evolucaoMensal()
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
            long tempoTotalMs
    ) {
        try {
            String evolucaoJson = objectMapper.writeValueAsString(resposta.evolucaoMensal());

            SimulacaoEntity entity = SimulacaoEntity.builder()
                    .idempotencyKey(idempotencyKey)
                    .perfil(perfil)
                    .politicaAplicada(resposta.politicaAplicada())
                    .mesesSobrevivencia(resposta.mesesSobrevivencia())
                    .diasAdicionais(resposta.diasAdicionais())
                    .houveTimeoutDados(resposta.houveTimeoutDados())
                    .tempoProcessamentoMs(tempoTotalMs)
                    .evolucaoMensalJson(evolucaoJson)
                    .build();

            return simulacaoRepository.save(entity);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Erro ao serializar evolução mensal da simulação", e);
        }



    }
}