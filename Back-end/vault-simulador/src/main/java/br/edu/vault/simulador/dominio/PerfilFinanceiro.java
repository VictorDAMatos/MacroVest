package br.edu.vault.simulador.dominio;

import br.edu.vault.simulador.dto.DetalhamentoCenarioDTO;
import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.List;

@Getter
@AllArgsConstructor
public class PerfilFinanceiro {
    private final Long id;
    private final String nome;
    private final double rendaMensal;
    private final double reservaTotal;
    private final double despesasFixas;
    private final double despesasVariaveis;
    private final List<Divida> dividas;
    private final double rendaFixaMensal;
    private final double rendaVariavelMensal;
    private final double despesasSensibilidadeCambioFixas;
    private final double despesasSensibilidadeCambioVariaveis;
    private final double despesasMoradiaFixas;
    private final double despesasMoradiaVariaveis;
    private final DetalhamentoCenarioDTO detalhamentoCenario;

    public double calcularGastoBaseMensal(String politica) {
        if (detalhamentoCenario == null) {
            return switch (politica) {
                case "ECONOMICA" -> despesasFixas + despesasVariaveis * 0.50;
                case "EMERGENCIA" -> despesasFixas * 0.85 + despesasVariaveis * 0.15;
                default -> despesasFixas + despesasVariaveis;
            };
        }
        double essenciais = detalhamentoCenario.despesasFixasEssenciais()
                + detalhamentoCenario.despesasVariaveisEssenciais();
        double naoEssenciais = detalhamentoCenario.despesasFixasNaoEssenciais()
                + detalhamentoCenario.despesasVariaveisNaoEssenciais();
        return switch (politica) {
            case "ECONOMICA" -> essenciais + naoEssenciais * 0.50;
            case "EMERGENCIA" -> essenciais;
            default -> essenciais + naoEssenciais;
        };
    }

    public double calcularSensibilidadeCambial(String politica) {
        if (detalhamentoCenario == null) {
            double informada = despesasSensibilidadeCambioFixas + despesasSensibilidadeCambioVariaveis;
            double base = despesasFixas + despesasVariaveis;
            if (informada > 0) return informada;
            return base * 0.30;
        }
        double essenciais = detalhamentoCenario.cambioFixasEssenciais()
                + detalhamentoCenario.cambioVariaveisEssenciais();
        double naoEssenciais = detalhamentoCenario.cambioFixasNaoEssenciais()
                + detalhamentoCenario.cambioVariaveisNaoEssenciais();
        return switch (politica) {
            case "ECONOMICA" -> essenciais + naoEssenciais * 0.50;
            case "EMERGENCIA" -> essenciais;
            default -> essenciais + naoEssenciais;
        };
    }

    public double calcularCustoMoradia(String politica) {
        if (detalhamentoCenario == null) {
            return despesasMoradiaFixas + despesasMoradiaVariaveis;
        }
        double essenciais = detalhamentoCenario.moradiaFixasEssenciais()
                + detalhamentoCenario.moradiaVariaveisEssenciais();
        double naoEssenciais = detalhamentoCenario.moradiaFixasNaoEssenciais()
                + detalhamentoCenario.moradiaVariaveisNaoEssenciais();
        return switch (politica) {
            case "ECONOMICA" -> essenciais + naoEssenciais * 0.50;
            case "EMERGENCIA" -> essenciais;
            default -> essenciais + naoEssenciais;
        };
    }

    public double calcularTotalDividasNoMes(int mesAtual) {
        if (dividas == null || dividas.isEmpty()) return 0.0;
        return dividas.stream()
                .filter(d -> mesAtual <= d.getParcelasRestantes())
                .mapToDouble(Divida::getValorParcela)
                .sum();
    }
}
