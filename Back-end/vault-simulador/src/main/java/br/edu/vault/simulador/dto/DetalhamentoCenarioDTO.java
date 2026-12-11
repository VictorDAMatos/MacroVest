package br.edu.vault.simulador.dto;

public record DetalhamentoCenarioDTO(
        double despesasFixasEssenciais,
        double despesasFixasNaoEssenciais,
        double despesasVariaveisEssenciais,
        double despesasVariaveisNaoEssenciais,
        double cambioFixasEssenciais,
        double cambioFixasNaoEssenciais,
        double cambioVariaveisEssenciais,
        double cambioVariaveisNaoEssenciais,
        double moradiaFixasEssenciais,
        double moradiaFixasNaoEssenciais,
        double moradiaVariaveisEssenciais,
        double moradiaVariaveisNaoEssenciais
) {}
