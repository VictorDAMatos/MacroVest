package br.edu.vault.api.exception;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.Map;

@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<?> handleResponseStatus(ResponseStatusException ex) {
        HttpStatus status = HttpStatus.valueOf(ex.getStatusCode().value());
        return ResponseEntity.status(status).body(Map.of(
                "timestamp", Instant.now().toString(),
                "status", status.value(),
                "erro", status.getReasonPhrase(),
                "mensagem", ex.getReason() != null ? ex.getReason() : "Erro na requisição"
        ));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<?> handleIllegalArgument(IllegalArgumentException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of(
                "timestamp", Instant.now().toString(),
                "status", 400,
                "erro", "Bad Request",
                "mensagem", ex.getMessage()
        ));
    }

    // O simulador recusou os dados (ex.: política inválida)
    @ExceptionHandler(HttpClientErrorException.class)
    public ResponseEntity<?> handleDadosRecusados(HttpClientErrorException ex) {
        return erro(HttpStatus.BAD_REQUEST, "Dados recusados pelo motor de simulação.");
    }

    // vault-simulador fora do ar ou com erro: não existe fallback para o cálculo
    @ExceptionHandler({ResourceAccessException.class, HttpServerErrorException.class})
    public ResponseEntity<?> handleSimuladorIndisponivel(RuntimeException ex) {
        return erro(HttpStatus.SERVICE_UNAVAILABLE, "Motor de simulação indisponível. Tente novamente.");
    }

    private ResponseEntity<?> erro(HttpStatus status, String mensagem) {
        return ResponseEntity.status(status).body(Map.of(
                "timestamp", Instant.now().toString(),
                "status", status.value(),
                "erro", status.getReasonPhrase(),
                "mensagem", mensagem
        ));
    }
}
