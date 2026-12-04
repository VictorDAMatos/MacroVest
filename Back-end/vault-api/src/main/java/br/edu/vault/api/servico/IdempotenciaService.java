package br.edu.vault.api.servico;

import br.edu.vault.api.dto.SimulacaoResponseDTO;
import br.edu.vault.api.repositorio.SimulacaoRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

@Slf4j
@Service
@RequiredArgsConstructor
public class IdempotenciaService {

    /** Resultado da execução; repetida = true quando nenhuma nova simulação foi disparada. */
    public record Resultado(SimulacaoResponseDTO simulacao, boolean repetida) {}

    private record EmAndamento(Long perfilId, CompletableFuture<SimulacaoResponseDTO> futuro) {}

    private final SimulacaoRepository simulacaoRepository;
    private final OrquestradorSimulacaoService orquestradorService;

    // Chaves sendo processadas agora. Vale para UMA instância do vault-api;
    // com várias réplicas, a reserva da chave teria que ir para o banco.
    private final ConcurrentHashMap<String, EmAndamento> emAndamento = new ConcurrentHashMap<>();

    public Resultado executar(String chave, Long perfilId, Supplier<SimulacaoResponseDTO> simulacao) {
        EmAndamento meu = new EmAndamento(perfilId, new CompletableFuture<>());

        // putIfAbsent é atômico: só uma requisição vira "dona" da chave
        EmAndamento dono = emAndamento.putIfAbsent(chave, meu);
        if (dono != null) {
            validarPerfil(dono.perfilId(), perfilId);
            log.info("[IDEMPOTENCIA] Chave '{}' em processamento -> aguardando o resultado", chave);
            return new Resultado(aguardar(dono.futuro()), true);
        }

        try {
            Optional<SimulacaoResponseDTO> salva = buscarSalva(chave, perfilId);
            SimulacaoResponseDTO resposta = salva.orElseGet(simulacao);
            meu.futuro().complete(resposta);
            return new Resultado(resposta, salva.isPresent());
        } catch (RuntimeException ex) {
            meu.futuro().completeExceptionally(ex); // quem estava esperando recebe o mesmo erro
            throw ex;
        } finally {
            emAndamento.remove(chave, meu);
        }
    }

    private Optional<SimulacaoResponseDTO> buscarSalva(String chave, Long perfilId) {
        return simulacaoRepository.findByIdempotencyKey(chave)
                .map(entity -> {
                    validarPerfil(entity.getPerfil().getId(), perfilId);
                    log.info("[IDEMPOTENCIA] Chave '{}' já processada -> simulação ID {}", chave, entity.getId());
                    return orquestradorService.converterParaDTO(entity);
                });
    }

    private void validarPerfil(Long perfilDaChave, Long perfilPedido) {
        if (!perfilDaChave.equals(perfilPedido)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "A chave de idempotência informada já foi utilizada em outro perfil.");
        }
    }

    private SimulacaoResponseDTO aguardar(CompletableFuture<SimulacaoResponseDTO> futuro) {
        try {
            return futuro.join();
        } catch (CompletionException ex) {
            if (ex.getCause() instanceof RuntimeException causa) {
                throw causa;
            }
            throw ex;
        }
    }
}
