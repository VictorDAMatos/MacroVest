package br.edu.vault.simulador.dominio;

import lombok.AllArgsConstructor;
import lombok.Getter;

@Getter
@AllArgsConstructor
public class Divida {
    private final String descricao;
    private final double valorParcela;
    private final int parcelasRestantes;
    private final double saldoDevedor;

    public Divida(String descricao, double valorParcela, int parcelasRestantes) {
        this(descricao, valorParcela, parcelasRestantes, valorParcela * parcelasRestantes);
    }

    public double saldoInicialConsiderado() {
        return saldoDevedor > 0 ? saldoDevedor : valorParcela * parcelasRestantes;
    }
}
