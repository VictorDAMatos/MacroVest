package br.edu.vault.simulador.dominio;

import lombok.Builder;
import java.util.List;

@Builder
public record PerfilFinanceiro(
        Long id,
        String nome,
        double rendaMensal,
        double reservaTotal,
        double despesasFixas,
        double despesasVariaveis,
        List<Divida> dividas
) {
    public double calcularTotalDividasNoMes(int mesAtual) {
        if (dividas == null || dividas.isEmpty()) {
            return 0.0;
        }
        return dividas.stream()
                .filter(d -> d.parcelasRestantes() >= mesAtual)
                .mapToDouble(Divida::valorParcela)
                .sum();
    }
}