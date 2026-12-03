package br.edu.vault.api;

import br.edu.vault.api.clientes.ClienteSimulador;
import br.edu.vault.api.clientes.FonteEventosHttp;
import br.edu.vault.api.clientes.FonteInflacaoHttp;
import br.edu.vault.api.dto.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.client.ResourceAccessException;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:vault_test_db;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop"})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class VaultIntegracaoTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private FonteInflacaoHttp fonteInflacaoHttp;

    @MockitoBean
    private FonteEventosHttp fonteEventosHttp;

    @MockitoBean
    private ClienteSimulador clienteSimulador;

    private Long perfilIdCriado;

    @BeforeEach
    void prepararPerfil() throws Exception {
        PerfilDTO novoPerfil = new PerfilDTO(
                null, "Lucas Silva", 6000.0, 15000.0, 2500.0, 1000.0, List.of()
        );

        String responseJson = mockMvc.perform(post("/perfis")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(novoPerfil)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        perfilIdCriado = objectMapper.readValue(responseJson, PerfilDTO.class).id();
    }

    @Test
    void deveGarantirIdempotenciaQuandoMesmaChaveForEnviadaDuasVezes() throws Exception {
        when(fonteInflacaoHttp.obterDados())
                .thenReturn(new InflacaoDTO("IPCA", 0.004, List.of(0.004), false));
        when(fonteEventosHttp.obterDados())
                .thenReturn(List.of());
        when(clienteSimulador.calcular(any()))
                .thenReturn(new SimulacaoResponseDTO(null, perfilIdCriado, "PADRAO", 4, 8, false, 12L, List.of()));

        SimulacaoRequestDTO req = new SimulacaoRequestDTO("PADRAO", true);
        String chave = "idem-test-123";

        // 1ª Chamada -> 201 Created e X-Idempotency-Hit: false
        String res1 = mockMvc.perform(post("/perfis/{id}/simulacoes", perfilIdCriado)
                        .header("Idempotency-Key", chave)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isCreated())
                .andExpect(header().string("X-Idempotency-Hit", "false"))
                .andReturn().getResponse().getContentAsString();

        // 2ª Chamada com a mesma chave -> 200 OK, X-Idempotency-Hit: true e mesmo simulacaoId
        String res2 = mockMvc.perform(post("/perfis/{id}/simulacoes", perfilIdCriado)
                        .header("Idempotency-Key", chave)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Idempotency-Hit", "true"))
                .andReturn().getResponse().getContentAsString();

        Long id1 = objectMapper.readValue(res1, SimulacaoResponseDTO.class).simulacaoId();
        Long id2 = objectMapper.readValue(res2, SimulacaoResponseDTO.class).simulacaoId();

        org.junit.jupiter.api.Assertions.assertEquals(id1, id2);
        // Garante que o simulador externo foi acionado apenas UMA vez
        verify(clienteSimulador, times(1)).calcular(any());
    }

    @Test
    void deveContinuarSimulacaoQuandoVaultDadosEstiverIndisponivel() throws Exception {
        when(fonteInflacaoHttp.obterDados())
                .thenThrow(new ResourceAccessException("Connection refused"));
        when(fonteEventosHttp.obterDados())
                .thenThrow(new ResourceAccessException("Connection refused"));
        when(clienteSimulador.calcular(any()))
                .thenReturn(new SimulacaoResponseDTO(null, perfilIdCriado, "EMERGENCIA", 6, 0, true, 15L, List.of()));

        SimulacaoRequestDTO req = new SimulacaoRequestDTO("EMERGENCIA", true);

        mockMvc.perform(post("/perfis/{id}/simulacoes", perfilIdCriado)
                        .header("Idempotency-Key", "idem-fallback-456")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.houveTimeoutDados").value(true))
                .andExpect(jsonPath("$.mesesSobrevivencia").value(6));
    }
}