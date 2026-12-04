package br.edu.vault.api.dto;

import java.util.List;

/** Eventos obtidos do vault-dados, indicando se vieram do fallback (lista vazia por falha). */
public record EventosResultado(List<EventoInesperadoDTO> eventos, boolean fallbackAplicado) {
}
