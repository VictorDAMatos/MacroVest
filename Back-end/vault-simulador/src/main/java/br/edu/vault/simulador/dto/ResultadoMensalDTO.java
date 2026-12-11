package br.edu.vault.simulador.dto;

public record ResultadoMensalDTO(int mes,
                                 double saldoInicial,
                                 double gastoCalculado,
                                 double impactoEventos,
                                 double saldoFinal,
                                 String observacao,
                                 double impactoInflacao,
                                 double rendaConsiderada,
                                 double pagamentosDividas) {
    public ResultadoMensalDTO(int mes, double saldoInicial, double gastoCalculado,
                              double impactoEventos, double saldoFinal, String observacao,
                              double impactoInflacao) {
        this(mes, saldoInicial, gastoCalculado, impactoEventos, saldoFinal, observacao,
                impactoInflacao, 0.0, 0.0);
    }
}
