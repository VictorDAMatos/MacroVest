package br.edu.vault.simulador.politicas;

import br.edu.vault.simulador.dominio.PerfilFinanceiro;

public class PoliticaEmergencia implements PoliticaConsumo {
    @Override public String getNome() { return "EMERGENCIA"; }
    @Override public double calcularGastoBaseMensal(PerfilFinanceiro perfil, int mesAtual) {
        return perfil.calcularGastoBaseMensal(getNome());
    }
}
