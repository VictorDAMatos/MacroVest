package br.edu.vault.simulador.dto;

public record CalculoRequestDTO(PerfilDTO perfil,
                                String tipoPolitica,
                                InflacaoDTO inflacao,
                                java.util.List<EventoInesperadoDTO> eventos,
                                String tipoCenario) {
    public CalculoRequestDTO(PerfilDTO perfil, String tipoPolitica, InflacaoDTO inflacao,
                             java.util.List<EventoInesperadoDTO> eventos) {
        this(perfil, tipoPolitica, inflacao, eventos, "DESEMPREGO");
    }
}
