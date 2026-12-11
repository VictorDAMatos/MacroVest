package br.edu.vault.simulador;

import br.edu.vault.simulador.dto.*;
import br.edu.vault.simulador.politicas.PoliticaConsumoFactory;
import br.edu.vault.simulador.servico.MotorSimulacaoService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class MotorSimulacaoServiceTest {

    private MotorSimulacaoService motorService;

    @BeforeEach
    void setUp() {
        motorService = new MotorSimulacaoService(new PoliticaConsumoFactory());
    }

    @Test
    void mantemCompatibilidadeComPerfisAntigosSemDetalhamento() {
        PerfilDTO perfil = new PerfilDTO(1L, "Ana", 5000.0, 10000.0, 2000.0, 2000.0, List.of());
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);

        SimulacaoResponseDTO padrao = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "DESEMPREGO"));
        SimulacaoResponseDTO economica = motorService.calcular(new CalculoRequestDTO(perfil, "ECONOMICA", semInflacao, List.of(), "DESEMPREGO"));
        SimulacaoResponseDTO emergencia = motorService.calcular(new CalculoRequestDTO(perfil, "EMERGENCIA", semInflacao, List.of(), "DESEMPREGO"));

        assertEquals(4000.0, padrao.evolucaoMensal().get(0).gastoCalculado(), 0.001);
        assertEquals(3000.0, economica.evolucaoMensal().get(0).gastoCalculado(), 0.001);
        assertEquals(2000.0, emergencia.evolucaoMensal().get(0).gastoCalculado(), 0.001);
    }

    @Test
    void aplicaPoliticasComDespesasEssenciaisEvolutariasClassificadas() {
        DetalhamentoCenarioDTO detalhe = new DetalhamentoCenarioDTO(
                1000, 500, 300, 200,
                100, 50, 30, 20,
                400, 100, 100, 50
        );
        PerfilDTO perfil = new PerfilDTO(2L, "Bia", 5000, 10000, 1500, 500, List.of(),
                5000, 0, 150, 50, 500, 150, detalhe);
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);

        double padrao = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "DESEMPREGO"))
                .evolucaoMensal().get(0).gastoCalculado();
        double economica = motorService.calcular(new CalculoRequestDTO(perfil, "ECONOMICA", semInflacao, List.of(), "DESEMPREGO"))
                .evolucaoMensal().get(0).gastoCalculado();
        double emergencia = motorService.calcular(new CalculoRequestDTO(perfil, "EMERGENCIA", semInflacao, List.of(), "DESEMPREGO"))
                .evolucaoMensal().get(0).gastoCalculado();

        assertEquals(2000.0, padrao, 0.001);
        assertEquals(1650.0, economica, 0.001);
        assertEquals(1300.0, emergencia, 0.001);
    }

    @Test
    void consideraRendaNoCenarioBaseMasDesconsideraRendaFixaNoDesemprego() {
        PerfilDTO perfil = new PerfilDTO(3L, "Carlos", 6500, 400, 3800, 120, List.of(),
                6500, 0, 0, 0, 0, 0, new DetalhamentoCenarioDTO(3800, 0, 120, 0, 0, 0, 0, 0, 0, 0, 0, 0));
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);

        SimulacaoResponseDTO base = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "BASE"));
        SimulacaoResponseDTO desemprego = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "DESEMPREGO"));

        assertEquals(6500.0, base.evolucaoMensal().get(0).rendaConsiderada(), 0.001);
        assertEquals(2980.0, base.evolucaoMensal().get(0).saldoFinal(), 0.001);
        assertEquals(0.0, desemprego.evolucaoMensal().get(0).rendaConsiderada(), 0.001);
        assertEquals(3, desemprego.diasAdicionais());
    }

    @Test
    void limitaUltimaParcelaAoSaldoDevedorReal() {
        PerfilDTO perfil = new PerfilDTO(4L, "Davi", 0, 500, 0, 0,
                List.of(new DividaDTO("Cartão", 22, 7, 137)));
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);

        SimulacaoResponseDTO resultado = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "DESEMPREGO"));

        assertEquals(22.0, resultado.evolucaoMensal().get(0).pagamentosDividas(), 0.001);
        assertEquals(5.0, resultado.evolucaoMensal().get(6).pagamentosDividas(), 0.001);
        assertEquals(0.0, resultado.evolucaoMensal().get(7).pagamentosDividas(), 0.001);
    }

    @Test
    void aplicaCenarioDeReservaReduzidaSobreVinteECincoPorCento() {
        PerfilDTO perfil = new PerfilDTO(5L, "Eva", 0, 1000, 100, 0, List.of());
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);

        SimulacaoResponseDTO resultado = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "RESERVA_REDUZIDA"));

        assertEquals(250.0, resultado.evolucaoMensal().get(0).saldoInicial(), 0.001);
    }

    @Test
    void aplicaDesvalorizacaoAosCustosSensibilizadosPelaCategoria() {
        DetalhamentoCenarioDTO detalhe = new DetalhamentoCenarioDTO(100, 0, 0, 0,
                100, 0, 0, 0, 0, 0, 0, 0);
        PerfilDTO perfil = new PerfilDTO(6L, "Fabi", 0, 1000, 100, 0, List.of(),
                0, 0, 100, 0, 0, 0, detalhe);
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);

        SimulacaoResponseDTO resultado = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "DESVALORIZACAO_MOEDA"));

        assertEquals(6.5, resultado.evolucaoMensal().get(0).impactoInflacao(), 0.001);
        assertEquals("DESVALORIZACAO_MOEDA", resultado.cenarioAplicado());
    }

    @Test
    void aplicaEventosDoDesastreMesmoQuandoAReservaEsgotaAntesDosEventos() {
        PerfilDTO perfil = new PerfilDTO(7L, "Gabi", 0, 100, 1000, 0, List.of());
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);

        SimulacaoResponseDTO resultado = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, List.of(), "DESASTRE_NATURAL"));

        assertEquals(4, resultado.eventosConsiderados().size());
        assertEquals(3, resultado.eventosConsiderados().get(0).mesOcorrencia());
        assertEquals("DESASTRE_NATURAL", resultado.cenarioAplicado());
    }

    @Test
    void deveDescontarEventosInesperadosNoMesDeOcorrencia() {
        PerfilDTO perfil = new PerfilDTO(8L, "Helena", 0, 6000, 2000, 0, List.of());
        InflacaoDTO semInflacao = new InflacaoDTO("TESTE", 0.0, List.of(), false);
        List<EventoInesperadoDTO> eventos = List.of(new EventoInesperadoDTO(2, "Reparo Carro", 2000.0));

        SimulacaoResponseDTO resultado = motorService.calcular(new CalculoRequestDTO(perfil, "PADRAO", semInflacao, eventos, "EVENTO_INESPERADO"));

        assertEquals(2, resultado.mesesSobrevivencia());
        assertEquals(2000.0, resultado.evolucaoMensal().get(1).impactoEventos(), 0.001);
        assertEquals(1, resultado.eventosConsiderados().size());
    }
}
