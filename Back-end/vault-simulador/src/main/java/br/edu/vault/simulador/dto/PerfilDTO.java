package br.edu.vault.simulador.dto;

public record PerfilDTO(Long id,
                        String nome,
                        double rendaMensal,
                        double reservaTotal,
                        double despesasFixas,
                        double despesasVariaveis,
                        java.util.List<DividaDTO> dividas,
                        double rendaFixaMensal,
                        double rendaVariavelMensal,
                        double despesasSensibilidadeCambioFixas,
                        double despesasSensibilidadeCambioVariaveis,
                        double despesasMoradiaFixas,
                        double despesasMoradiaVariaveis,
                        DetalhamentoCenarioDTO detalhamentoCenario) {
    public PerfilDTO(Long id, String nome, double rendaMensal, double reservaTotal,
                     double despesasFixas, double despesasVariaveis, java.util.List<DividaDTO> dividas) {
        this(id, nome, rendaMensal, reservaTotal, despesasFixas, despesasVariaveis, dividas,
                rendaMensal, 0, 0, 0, 0, 0, null);
    }

    public PerfilDTO(Long id, String nome, double rendaMensal, double reservaTotal,
                     double despesasFixas, double despesasVariaveis, java.util.List<DividaDTO> dividas,
                     double rendaFixaMensal, double rendaVariavelMensal,
                     double despesasSensibilidadeCambioFixas, double despesasSensibilidadeCambioVariaveis,
                     double despesasMoradiaFixas, double despesasMoradiaVariaveis) {
        this(id, nome, rendaMensal, reservaTotal, despesasFixas, despesasVariaveis, dividas,
                rendaFixaMensal, rendaVariavelMensal, despesasSensibilidadeCambioFixas,
                despesasSensibilidadeCambioVariaveis, despesasMoradiaFixas, despesasMoradiaVariaveis, null);
    }
}
