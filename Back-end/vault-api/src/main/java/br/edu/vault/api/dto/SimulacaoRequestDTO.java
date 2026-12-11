package br.edu.vault.api.dto;

public record SimulacaoRequestDTO(
        String tipoPolitica,
        Boolean incluirEventosInesperados,
        String tipoCenario
) {
    public SimulacaoRequestDTO(String tipoPolitica, Boolean incluirEventosInesperados) {
        this(tipoPolitica, incluirEventosInesperados, "DESEMPREGO");
    }
}
