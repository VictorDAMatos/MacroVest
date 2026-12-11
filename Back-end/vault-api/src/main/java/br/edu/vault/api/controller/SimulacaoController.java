package br.edu.vault.api.controller;

import br.edu.vault.api.dto.SimulacaoRequestDTO;
import br.edu.vault.api.dto.SimulacaoResponseDTO;
import br.edu.vault.api.servico.IdempotenciaService;
import br.edu.vault.api.servico.OrquestradorSimulacaoService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequiredArgsConstructor
public class SimulacaoController {

    private final OrquestradorSimulacaoService orquestradorService;
    private final IdempotenciaService idempotenciaService;

    @PostMapping("/perfis/{id}/simulacoes")
    public ResponseEntity<SimulacaoResponseDTO> criarSimulacao(
            @PathVariable("id") Long perfilId,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody(required = false) SimulacaoRequestDTO request
    ) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "O cabeçalho 'Idempotency-Key' é obrigatório para executar simulações."
            );
        }

        String politica = (request != null && request.tipoPolitica() != null)
                ? request.tipoPolitica()
                : "PADRAO";

        String cenario = (request != null && request.tipoCenario() != null && !request.tipoCenario().isBlank())
                ? request.tipoCenario() : "DESEMPREGO";
        boolean incluirEventos = request == null || request.incluirEventosInesperados() == null
                ? true : request.incluirEventosInesperados();

        String chave = idempotencyKey.trim();
        IdempotenciaService.Resultado resultado = idempotenciaService.executar(chave, perfilId,
                () -> orquestradorService.executarSimulacao(perfilId, politica, incluirEventos, cenario, chave));

        // 201 = simulação nova; 200 = repetição da mesma chave
        return ResponseEntity.status(resultado.repetida() ? HttpStatus.OK : HttpStatus.CREATED)
                .header("X-Idempotency-Hit", String.valueOf(resultado.repetida()))
                .body(resultado.simulacao());
    }

    @GetMapping("/simulacoes/{id}")
    public ResponseEntity<SimulacaoResponseDTO> buscarSimulacao(@PathVariable("id") Long simulacaoId) {
        return ResponseEntity.ok(orquestradorService.buscarPorId(simulacaoId));
    }
}