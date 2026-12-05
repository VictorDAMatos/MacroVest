package br.edu.vault.api.dto;

import java.util.List;

public record ComparacaoPoliticasResponseDTO(
        Long perfilId,
        boolean houveTimeoutDados,
        long tempoProcessamentoMs,
        List<EventoInesperadoDTO> eventosAplicados,
        SimulacaoResponseDTO padrao,
        SimulacaoResponseDTO economica,
        SimulacaoResponseDTO emergencia,
        int ganhoDiasEconomicaSobrePadrao,
        int ganhoDiasEmergenciaSobrePadrao
) {}