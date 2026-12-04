package br.edu.vault.api.clientes;

import br.edu.vault.api.dto.EventoInesperadoDTO;
import br.edu.vault.api.dto.EventosResultado;
import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import io.github.resilience4j.retry.annotation.Retry;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.util.List;

@Slf4j
@Component
@RequiredArgsConstructor
public class FonteEventosHttp implements FonteDados<EventosResultado> {

    private final RestClient dadosRestClient;

    @Override
    @CircuitBreaker(name = "vaultDadosCB")
    // O fallback fica no Retry (camada externa): só roda depois que as tentativas acabam
    @Retry(name = "vaultDadosRetry", fallbackMethod = "fallbackEventos")
    public EventosResultado obterDados() {
        log.debug("[HTTP] Consultando /eventos no vault-dados...");
        List<EventoInesperadoDTO> eventos = dadosRestClient.get()
                .uri("/eventos")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
        return new EventosResultado(eventos, false);
    }

    public EventosResultado fallbackEventos(Throwable ex) {
        log.warn("[RESILIENCE4J - FALLBACK] Lista vazia de eventos acionada. Motivo: {}", ex.toString());
        return new EventosResultado(List.of(), true);
    }
}
