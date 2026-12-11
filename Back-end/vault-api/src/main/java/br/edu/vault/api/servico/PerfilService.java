package br.edu.vault.api.servico;

import br.edu.vault.api.dominio.DividaEntity;
import br.edu.vault.api.dominio.PerfilEntity;
import br.edu.vault.api.dto.DividaDTO;
import br.edu.vault.api.dto.PerfilDTO;
import br.edu.vault.api.dto.DetalhamentoCenarioDTO;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import br.edu.vault.api.repositorio.PerfilRepository;
import br.edu.vault.api.repositorio.SimulacaoRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@Service
@RequiredArgsConstructor
public class PerfilService {

    private final PerfilRepository perfilRepository;
    private final SimulacaoRepository simulacaoRepository;
    private final ObjectMapper objectMapper;

    @Transactional
    public PerfilDTO criarPerfil(PerfilDTO dto) {
        if (dto.nome() == null || dto.nome().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "O nome do perfil é obrigatório.");
        }
        if (dto.rendaMensal() < 0 || dto.reservaTotal() < 0 || dto.despesasFixas() < 0 || dto.despesasVariaveis() < 0
                || dto.rendaFixaMensal() < 0 || dto.rendaVariavelMensal() < 0
                || !Double.isFinite(dto.rendaMensal()) || !Double.isFinite(dto.reservaTotal())
                || !Double.isFinite(dto.despesasFixas()) || !Double.isFinite(dto.despesasVariaveis())
                || !Double.isFinite(dto.rendaFixaMensal()) || !Double.isFinite(dto.rendaVariavelMensal())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Valores financeiros devem ser finitos e não podem ser negativos.");
        }
        validarRenda(dto);
        validarDividas(dto);
        validarDetalhamento(dto);

        boolean possuiRendaSeparada = dto.rendaFixaMensal() + dto.rendaVariavelMensal() > 0;
        double rendaFixa = possuiRendaSeparada ? dto.rendaFixaMensal() : dto.rendaMensal();
        double rendaVariavel = possuiRendaSeparada ? dto.rendaVariavelMensal() : 0.0;

        PerfilEntity entity = PerfilEntity.builder()
                .nome(dto.nome())
                .rendaMensal(dto.rendaMensal())
                .rendaFixaMensal(rendaFixa)
                .rendaVariavelMensal(rendaVariavel)
                .reservaTotal(dto.reservaTotal())
                .despesasFixas(dto.despesasFixas())
                .despesasVariaveis(dto.despesasVariaveis())
                .despesasSensibilidadeCambioFixas(dto.despesasSensibilidadeCambioFixas())
                .despesasSensibilidadeCambioVariaveis(dto.despesasSensibilidadeCambioVariaveis())
                .despesasMoradiaFixas(dto.despesasMoradiaFixas())
                .despesasMoradiaVariaveis(dto.despesasMoradiaVariaveis())
                .detalhamentoCenarioJson(serializarDetalhamento(dto.detalhamentoCenario()))
                .build();

        if (dto.dividas() != null) {
            dto.dividas().forEach(d -> {
                DividaEntity divida = DividaEntity.builder()
                        .descricao(d.descricao())
                        .valorParcela(d.valorParcela())
                        .parcelasRestantes(d.parcelasRestantes())
                        .saldoDevedor(d.saldoDevedor() > 0 ? d.saldoDevedor() : d.valorParcela() * d.parcelasRestantes())
                        .build();
                entity.adicionarDivida(divida);
            });
        }

        return converterParaDTO(perfilRepository.save(entity));
    }

    @Transactional(readOnly = true)
    public PerfilDTO buscarPorId(Long id) {
        PerfilEntity entity = perfilRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Perfil não encontrado com ID: " + id));
        return converterParaDTO(entity);
    }

    @Transactional
    public void excluir(Long id) {
        PerfilEntity entity = perfilRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Perfil não encontrado com ID: " + id));
        // Exclui primeiro as simulações para respeitar a FK simulacoes.perfil_id.
        // As dívidas são removidas em cascata pelo relacionamento de PerfilEntity.
        simulacaoRepository.deleteAllByPerfilId(id);
        perfilRepository.delete(entity);
    }

    public PerfilDTO converterParaDTO(PerfilEntity entity) {
        List<DividaDTO> dividasDTO = entity.getDividas().stream()
                .map(d -> new DividaDTO(d.getDescricao(), d.getValorParcela(), d.getParcelasRestantes(),
                        d.getSaldoDevedor() > 0 ? d.getSaldoDevedor() : d.getValorParcela() * d.getParcelasRestantes()))
                .toList();

        double rendaFixa = entity.getRendaFixaMensal() + entity.getRendaVariavelMensal() > 0
                ? entity.getRendaFixaMensal() : entity.getRendaMensal();
        double rendaVariavel = entity.getRendaFixaMensal() + entity.getRendaVariavelMensal() > 0
                ? entity.getRendaVariavelMensal() : 0.0;

        return new PerfilDTO(
                entity.getId(), entity.getNome(), entity.getRendaMensal(), entity.getReservaTotal(),
                entity.getDespesasFixas(), entity.getDespesasVariaveis(), dividasDTO,
                rendaFixa, rendaVariavel,
                entity.getDespesasSensibilidadeCambioFixas(), entity.getDespesasSensibilidadeCambioVariaveis(),
                entity.getDespesasMoradiaFixas(), entity.getDespesasMoradiaVariaveis(),
                lerDetalhamento(entity.getDetalhamentoCenarioJson())
        );
    }

    private void validarRenda(PerfilDTO dto) {
        double rendaSeparada = dto.rendaFixaMensal() + dto.rendaVariavelMensal();
        if (rendaSeparada > 0 && Math.abs(rendaSeparada - dto.rendaMensal()) > 0.01) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "A renda mensal deve corresponder à soma das rendas fixa e variável.");
        }
    }

    private void validarDividas(PerfilDTO dto) {
        if (dto.dividas() == null) return;
        for (DividaDTO divida : dto.dividas()) {
            if (divida == null || divida.descricao() == null || divida.descricao().isBlank()
                    || !Double.isFinite(divida.valorParcela()) || !Double.isFinite(divida.saldoDevedor())
                    || divida.valorParcela() < 0 || divida.saldoDevedor() < 0 || divida.parcelasRestantes() < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Cada dívida precisa ter descrição e valores válidos, sem números negativos.");
            }
            if (divida.saldoDevedor() > 0 && divida.valorParcela() <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Informe uma parcela mensal maior que zero para cada dívida com saldo devedor.");
            }
        }
    }

    private void validarDetalhamento(PerfilDTO dto) {
        DetalhamentoCenarioDTO d = dto.detalhamentoCenario();
        if (d == null) return;
        double[] valores = {
                d.despesasFixasEssenciais(), d.despesasFixasNaoEssenciais(),
                d.despesasVariaveisEssenciais(), d.despesasVariaveisNaoEssenciais(),
                d.cambioFixasEssenciais(), d.cambioFixasNaoEssenciais(),
                d.cambioVariaveisEssenciais(), d.cambioVariaveisNaoEssenciais(),
                d.moradiaFixasEssenciais(), d.moradiaFixasNaoEssenciais(),
                d.moradiaVariaveisEssenciais(), d.moradiaVariaveisNaoEssenciais()
        };
        for (double valor : valores) {
            if (!Double.isFinite(valor) || valor < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "O detalhamento do perfil contém valores negativos ou inválidos.");
            }
        }
        double fixasDetalhadas = d.despesasFixasEssenciais() + d.despesasFixasNaoEssenciais();
        double variaveisDetalhadas = d.despesasVariaveisEssenciais() + d.despesasVariaveisNaoEssenciais();
        if (Math.abs(fixasDetalhadas - dto.despesasFixas()) > 0.01
                || Math.abs(variaveisDetalhadas - dto.despesasVariaveis()) > 0.01) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "A soma das despesas essenciais e não essenciais deve corresponder aos totais fixos e variáveis informados.");
        }
    }

    private String serializarDetalhamento(DetalhamentoCenarioDTO detalhamento) {
        if (detalhamento == null) return null;
        try {
            return objectMapper.writeValueAsString(detalhamento);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Não foi possível salvar o detalhamento dos cenários do perfil.", e);
        }
    }

    private DetalhamentoCenarioDTO lerDetalhamento(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            return objectMapper.readValue(json, DetalhamentoCenarioDTO.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Não foi possível recuperar o detalhamento dos cenários do perfil.", e);
        }
    }
}
