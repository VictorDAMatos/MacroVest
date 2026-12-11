package br.edu.vault.simulador.politicas;

import br.edu.vault.simulador.dominio.PerfilFinanceiro;

public class PoliticaEconomica implements PoliticaConsumo {
    @Override public String getNome() { return "ECONOMICA"; }
    @Override public double calcularGastoBaseMensal(PerfilFinanceiro perfil, int mesAtual) {
        return perfil.calcularGastoBaseMensal(getNome());
    }
}
