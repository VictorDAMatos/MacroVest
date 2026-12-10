package br.edu.vault.dados.dto;

public record EventoCatalogoDTO(
        String descricao,
        double valorMinimo,
        double valorMaximo,
        double probabilidade
) {}