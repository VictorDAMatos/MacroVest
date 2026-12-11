package br.edu.vault.api.dto;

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
