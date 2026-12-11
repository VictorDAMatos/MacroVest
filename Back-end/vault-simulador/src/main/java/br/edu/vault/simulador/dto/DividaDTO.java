package br.edu.vault.simulador.dto;

public record DividaDTO(String descricao,
                        double valorParcela,
                        int parcelasRestantes,
                        double saldoDevedor) {
    public DividaDTO(String descricao, double valorParcela, int parcelasRestantes) {
        this(descricao, valorParcela, parcelasRestantes, valorParcela * parcelasRestantes);
    }
}
