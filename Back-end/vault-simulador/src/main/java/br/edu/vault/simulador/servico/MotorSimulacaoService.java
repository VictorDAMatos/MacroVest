package br.edu.vault.simulador.servico;

import br.edu.vault.simulador.dominio.Divida;
import br.edu.vault.simulador.dominio.PerfilFinanceiro;
import br.edu.vault.simulador.dto.*;
import br.edu.vault.simulador.politicas.PoliticaConsumo;
import br.edu.vault.simulador.politicas.PoliticaConsumoFactory;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class MotorSimulacaoService {

    private static final int LIMITE_MAXIMO_MESES = 600;
    private static final double INFLACAO_PADRAO_MENSAL = 0.0040;
    private final PoliticaConsumoFactory politicaFactory;

    public SimulacaoResponseDTO calcular(CalculoRequestDTO request) {
        long inicioNs = System.nanoTime();
        PerfilFinanceiro perfil = converterParaDominio(request.perfil());
        PoliticaConsumo politica = politicaFactory.obter(request.tipoPolitica());
        String cenario = normalizarCenario(request.tipoCenario());

        double rendaFixa = perfil.getRendaFixaMensal();
        double rendaVariavel = perfil.getRendaVariavelMensal();
        if (rendaFixa + rendaVariavel <= 0 && perfil.getRendaMensal() > 0) {
            rendaFixa = perfil.getRendaMensal();
        }
        double rendaTotal = rendaFixa + rendaVariavel;
        double rendaConsiderada = "DESEMPREGO".equals(cenario) ? rendaVariavel : rendaTotal;
        double fatorReserva = "RESERVA_REDUZIDA".equals(cenario) ? 0.25 : 1.0;
        double fatorDespesas = "ALTO_COMPROMETIMENTO".equals(cenario) ? 1.35 : 1.0;
        double fatorDividas = "ALTO_COMPROMETIMENTO".equals(cenario) ? 1.35 : 1.0;
        double saldoAtual = arredondar(perfil.getReservaTotal() * fatorReserva);
        double fatorInflacaoAcumulada = 1.0;

        List<DividaEstado> dividas = criarEstadosDividas(perfil.getDividas());
        List<EventoInesperadoDTO> eventos = new ArrayList<>();
        if (request.eventos() != null) eventos.addAll(request.eventos());
        if ("DESASTRE_NATURAL".equals(cenario)) {
            eventos.addAll(criarEventosDesastre(perfil, politica, fatorDespesas, fatorDividas));
        }
        eventos.sort(java.util.Comparator.comparingInt(EventoInesperadoDTO::mesOcorrencia));

        List<ResultadoMensalDTO> evolucaoMensal = new ArrayList<>();
        int mesesCompletos = 0;
        int diasAdicionais = 0;
        boolean inflacaoPadraoForcada = "INFLACAO_INDISPONIVEL".equals(cenario);

        for (int mes = 1; mes <= LIMITE_MAXIMO_MESES; mes++) {
            double saldoInicial = saldoAtual;
            double gastoBase = arredondar(politica.calcularGastoBaseMensal(perfil, mes) * fatorDespesas);
            double taxaInflacaoMes = inflacaoPadraoForcada
                    ? INFLACAO_PADRAO_MENSAL
                    : obterTaxaInflacaoDoMes(request.inflacao(), mes);
            fatorInflacaoAcumulada *= (1.0 + taxaInflacaoMes);
            double gastoCorrigido = arredondar(gastoBase * fatorInflacaoAcumulada);
            double impactoInflacao = arredondar(gastoCorrigido - gastoBase);

            if ("DESVALORIZACAO_MOEDA".equals(cenario)) {
                double sensibilidadeCambio = sensibilidadePelaPolitica(perfil, politica);
                double pressaoCambial = Math.min(0.60, 0.05 + 0.015 * mes);
                double impactoCambial = arredondar(sensibilidadeCambio * pressaoCambial);
                gastoCorrigido = arredondar(gastoCorrigido + impactoCambial);
                impactoInflacao = arredondar(impactoInflacao + impactoCambial);
            }

            double pagamentoDividas = calcularPagamentoDividas(dividas, fatorDividas);
            final int mesCorrente = mes;
            List<EventoInesperadoDTO> eventosDoMes = eventos.stream()
                    .filter(e -> e.mesOcorrencia() == mesCorrente)
                    .toList();
            double impactoEventos = arredondar(eventosDoMes.stream()
                    .mapToDouble(EventoInesperadoDTO::impactoFinanceiro).sum());

            double saidas = arredondar(gastoCorrigido + pagamentoDividas + impactoEventos);
            double deficit = arredondar(saidas - rendaConsiderada);
            if (deficit <= 0 || saldoInicial >= deficit) {
                saldoAtual = arredondar(saldoInicial - deficit);
                mesesCompletos++;
                String observacao = eventosDoMes.isEmpty()
                        ? "Período coberto integralmente"
                        : "Eventos aplicados: " + eventosDoMes.stream().map(EventoInesperadoDTO::descricao).toList();
                evolucaoMensal.add(new ResultadoMensalDTO(
                        mes, saldoInicial, gastoCorrigido, impactoEventos, saldoAtual,
                        observacao, impactoInflacao, rendaConsiderada, pagamentoDividas
                ));
            } else {
                diasAdicionais = Math.min(29, (int) Math.floor((saldoInicial / deficit) * 30.0));
                saldoAtual = 0.0;
                evolucaoMensal.add(new ResultadoMensalDTO(
                        mes, saldoInicial, gastoCorrigido, impactoEventos, 0.0,
                        String.format("Reserva esgotada após %d dias deste mês", diasAdicionais),
                        impactoInflacao, rendaConsiderada, pagamentoDividas
                ));
                break;
            }
        }

        long tempoProcessamentoMs = (System.nanoTime() - inicioNs) / 1_000_000L;
        boolean houveTimeout = inflacaoPadraoForcada
                || (request.inflacao() != null && request.inflacao().fallbackAplicado());
        return new SimulacaoResponseDTO(
                null, perfil.getId(), politica.getNome(), mesesCompletos, diasAdicionais,
                houveTimeout, tempoProcessamentoMs, evolucaoMensal, eventos, cenario
        );
    }

    private List<DividaEstado> criarEstadosDividas(List<Divida> dividas) {
        if (dividas == null) return new ArrayList<>();
        return dividas.stream().map(divida -> new DividaEstado(
                divida.getValorParcela(), divida.getParcelasRestantes(), divida.saldoInicialConsiderado()
        )).collect(java.util.stream.Collectors.toCollection(ArrayList::new));
    }

    private double calcularPagamentoDividas(List<DividaEstado> dividas, double fator) {
        double total = 0.0;
        for (DividaEstado divida : dividas) {
            if (divida.mesesRestantes <= 0 || divida.saldoRestante <= 0) continue;
            double pagamento = Math.min(divida.parcela * fator, divida.saldoRestante);
            divida.saldoRestante = arredondar(divida.saldoRestante - pagamento);
            divida.mesesRestantes--;
            total += pagamento;
        }
        return arredondar(total);
    }

    private List<EventoInesperadoDTO> criarEventosDesastre(
            PerfilFinanceiro perfil, PoliticaConsumo politica, double fatorDespesas, double fatorDividas
    ) {
        double despesas = politica.calcularGastoBaseMensal(perfil, 1) * fatorDespesas;
        double parcelas = criarEstadosDividas(perfil.getDividas()).stream()
                .mapToDouble(d -> Math.min(d.parcela * fatorDividas, d.saldoRestante)).sum();
        double saidas = despesas + parcelas;
        double moradia = moradiaPelaPolitica(perfil, politica) * fatorDespesas;
        double custoTemporario = Math.max(moradia, saidas * 0.25);
        List<EventoInesperadoDTO> eventos = new ArrayList<>();
        eventos.add(new EventoInesperadoDTO(3,
                "Reparos emergenciais após enchentes e danos estruturais", arredondar(saidas * 2.0)));
        for (int mes = 4; mes <= 6; mes++) {
            eventos.add(new EventoInesperadoDTO(mes,
                    "Moradia temporária e deslocamento", arredondar(custoTemporario)));
        }
        return eventos;
    }

    private double moradiaPelaPolitica(PerfilFinanceiro perfil, PoliticaConsumo politica) {
        return perfil.calcularCustoMoradia(politica.getNome());
    }

    private double sensibilidadePelaPolitica(PerfilFinanceiro perfil, PoliticaConsumo politica) {
        return perfil.calcularSensibilidadeCambial(politica.getNome());
    }

    private String normalizarCenario(String cenario) {
        if (cenario == null || cenario.isBlank()) return "DESEMPREGO";
        String normalized = cenario.trim().toUpperCase();
        return switch (normalized) {
            case "UNEMPLOYMENT", "DESEMPREGO" -> "DESEMPREGO";
            case "BASE", "CENARIO_BASE" -> "BASE";
            case "LOW-RESERVE", "LOW_RESERVE", "RESERVA_REDUZIDA" -> "RESERVA_REDUZIDA";
            case "HIGH-COMMITMENT", "HIGH_COMMITMENT", "ALTO_COMPROMETIMENTO" -> "ALTO_COMPROMETIMENTO";
            case "UNEXPECTED", "EVENTO_INESPERADO" -> "EVENTO_INESPERADO";
            case "INFLATION-UNAVAILABLE", "INFLATION_UNAVAILABLE", "INFLACAO_INDISPONIVEL" -> "INFLACAO_INDISPONIVEL";
            case "CURRENCY-DEVALUATION", "CURRENCY_DEVALUATION", "DESVALORIZACAO_MOEDA" -> "DESVALORIZACAO_MOEDA";
            case "NATURAL-DISASTER", "NATURAL_DISASTER", "DESASTRE_NATURAL" -> "DESASTRE_NATURAL";
            default -> throw new IllegalArgumentException("Cenário inválido: " + cenario);
        };
    }

    private double obterTaxaInflacaoDoMes(InflacaoDTO inflacao, int mes) {
        if (inflacao == null) return 0.0;
        List<Double> projecao = inflacao.projecaoMensal();
        if (projecao != null && (mes - 1) < projecao.size()) return projecao.get(mes - 1);
        return inflacao.taxaMensalMedia();
    }

    private PerfilFinanceiro converterParaDominio(PerfilDTO dto) {
        List<Divida> dividas = dto.dividas() == null ? List.of() : dto.dividas().stream()
                .map(d -> new Divida(d.descricao(), d.valorParcela(), d.parcelasRestantes(),
                        d.saldoDevedor() > 0 ? d.saldoDevedor() : d.valorParcela() * d.parcelasRestantes()))
                .toList();
        double rendaFixa = dto.rendaFixaMensal() + dto.rendaVariavelMensal() > 0
                ? dto.rendaFixaMensal() : dto.rendaMensal();
        double rendaVariavel = dto.rendaFixaMensal() + dto.rendaVariavelMensal() > 0
                ? dto.rendaVariavelMensal() : 0.0;
        return new PerfilFinanceiro(
                dto.id(), dto.nome(), dto.rendaMensal(), dto.reservaTotal(),
                dto.despesasFixas(), dto.despesasVariaveis(), dividas,
                rendaFixa, rendaVariavel,
                dto.despesasSensibilidadeCambioFixas(), dto.despesasSensibilidadeCambioVariaveis(),
                dto.despesasMoradiaFixas(), dto.despesasMoradiaVariaveis(), dto.detalhamentoCenario()
        );
    }

    private double arredondar(double valor) { return Math.round(valor * 100.0) / 100.0; }

    private static final class DividaEstado {
        private final double parcela;
        private int mesesRestantes;
        private double saldoRestante;
        private DividaEstado(double parcela, int mesesRestantes, double saldoRestante) {
            this.parcela = parcela;
            this.mesesRestantes = mesesRestantes;
            this.saldoRestante = saldoRestante;
        }
    }
}
