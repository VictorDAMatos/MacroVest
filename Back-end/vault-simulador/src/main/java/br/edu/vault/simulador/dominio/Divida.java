package br.edu.vault.simulador.dominio;

public record Divida(
        String descricao,
        double valorParcela,
        int parcelasRestantes
) {}