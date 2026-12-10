package br.edu.vault.dados.controller;

import br.edu.vault.dados.dto.EventoInesperadoDTO;
import br.edu.vault.dados.dto.InflacaoDTO;
import br.edu.vault.dados.fontes.FonteEventosArquivo;
import br.edu.vault.dados.fontes.FonteInflacaoFixture;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@RestController
@RequiredArgsConstructor
public class DadosController {

    private final FonteInflacaoFixture fonteInflacaoFixture;
    private final FonteEventosArquivo fonteEventosArquivo;

    @GetMapping("/inflacao")
    public InflacaoDTO obterInflacao(
            @RequestParam(required = false, defaultValue = "0") long delayMs,
            @RequestParam(required = false, defaultValue = "false") boolean falhar
    ) throws InterruptedException {
        aplicarCaos(delayMs, falhar);
        return fonteInflacaoFixture.obterDados();
    }

    @GetMapping("/eventos")
    public List<EventoInesperadoDTO> obterEventos(
            @RequestParam(required = false, defaultValue = "0") long delayMs,
            @RequestParam(required = false, defaultValue = "false") boolean falhar,
            @RequestParam(required = false) Long seed
    ) throws InterruptedException {
        aplicarCaos(delayMs, falhar);
        return fonteEventosArquivo.obterDadosComSeed(seed);
    }

    private void aplicarCaos(long delayMs, boolean falhar) throws InterruptedException {
        if (delayMs > 0) {
            Thread.sleep(delayMs);
        }
        if (falhar) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Falha simulada no serviço vault-dados"
            );
        }
    }
}