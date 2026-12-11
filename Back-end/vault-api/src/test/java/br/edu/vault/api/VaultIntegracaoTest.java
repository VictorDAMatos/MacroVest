package br.edu.vault.api;

import br.edu.vault.api.dto.PerfilDTO;
import br.edu.vault.api.dto.SimulacaoRequestDTO;
import br.edu.vault.api.dto.SimulacaoResponseDTO;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Em vez de mockar as classes do vault-api, sobe servidores HTTP falsos no lugar de
 * vault-dados e vault-simulador. Assim Retry, Circuit Breaker e Fallback rodam de verdade.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:vault_test_db;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop"})
@AutoConfigureMockMvc
class VaultIntegracaoTest {

    static final AtomicInteger chamadasInflacao = new AtomicInteger();
    static final AtomicInteger chamadasSimulador = new AtomicInteger();
    static volatile boolean inflacaoFora;
    static volatile boolean eventosFora;

    @DynamicPropertySource
    static void servidoresFalsos(DynamicPropertyRegistry registry) throws IOException {
        HttpServer dados = servidor();
        dados.createContext("/inflacao", troca -> {
            chamadasInflacao.incrementAndGet();
            responder(troca, inflacaoFora ? 503 : 200,
                    "{\"fonte\":\"TESTE\",\"taxaMensalMedia\":0.004,\"projecaoMensal\":[],\"fallbackAplicado\":false}");
        });
        dados.createContext("/eventos", troca -> responder(troca, eventosFora ? 503 : 200, "[]"));

        HttpServer simulador = servidor();
        simulador.createContext("/calcular", troca -> {
            chamadasSimulador.incrementAndGet();
            pausar(300); // abre uma janela para o teste de concorrência
            responder(troca, 200, "{\"politicaAplicada\":\"PADRAO\",\"mesesSobrevivencia\":4,"
                    + "\"diasAdicionais\":8,\"houveTimeoutDados\":false,\"evolucaoMensal\":[]}");
        });

        registry.add("vault.servicos.dados-url", () -> url(dados));
        registry.add("vault.servicos.simulador-url", () -> url(simulador));
    }

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired CircuitBreakerRegistry circuitBreakers;

    private Long perfilId;

    @BeforeEach
    void preparar() throws Exception {
        inflacaoFora = false;
        eventosFora = false;
        chamadasInflacao.set(0);
        chamadasSimulador.set(0);
        circuitBreakers.circuitBreaker("vaultDadosCB").reset();

        PerfilDTO perfil = new PerfilDTO(null, "Lucas", 6000.0, 15000.0, 2500.0, 1000.0, List.of());
        String json = mockMvc.perform(post("/perfis")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(perfil)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        perfilId = objectMapper.readValue(json, PerfilDTO.class).id();
    }

    @Test
    void fluxoFeliz() throws Exception {
        MvcResult resultado = simular(UUID.randomUUID().toString());

        assertEquals(201, resultado.getResponse().getStatus());
        SimulacaoResponseDTO dto = ler(resultado);
        assertFalse(dto.houveTimeoutDados());
        assertTrue(dto.avisos().isEmpty());
    }

    @Test
    void chaveRepetidaNaoDisparaNovaSimulacao() throws Exception {
        String chave = UUID.randomUUID().toString();

        MvcResult primeira = simular(chave);
        MvcResult segunda = simular(chave);

        assertEquals(201, primeira.getResponse().getStatus());
        assertEquals(200, segunda.getResponse().getStatus());
        assertEquals("true", segunda.getResponse().getHeader("X-Idempotency-Hit"));
        assertEquals(ler(primeira).simulacaoId(), ler(segunda).simulacaoId());
        assertEquals(1, chamadasSimulador.get());
    }

    @Test
    void requisicoesSimultaneasComMesmaChaveCalculamUmaVez() throws Exception {
        String chave = UUID.randomUUID().toString();
        var executor = Executors.newFixedThreadPool(2);
        try {
            var a = CompletableFuture.supplyAsync(() -> simularSemExcecao(chave), executor);
            var b = CompletableFuture.supplyAsync(() -> simularSemExcecao(chave), executor);

            assertEquals(ler(a.join()).simulacaoId(), ler(b.join()).simulacaoId());
            assertEquals(1, chamadasSimulador.get());
        } finally {
            executor.shutdown();
        }
    }

    @Test
    void vaultDadosForaUsaFallbackERegistraNoRelatorio() throws Exception {
        inflacaoFora = true;
        eventosFora = true;

        SimulacaoResponseDTO dto = ler(simular(UUID.randomUUID().toString()));

        assertTrue(dto.houveTimeoutDados());
        assertEquals(2, dto.avisos().size());
    }

    @Test
    void retryTentaTresVezesAntesDoFallback() throws Exception {
        inflacaoFora = true;

        // Sem eventos, só a inflação usa o circuit breaker e a contagem fica determinística
        mockMvc.perform(post("/perfis/{id}/simulacoes", perfilId)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new SimulacaoRequestDTO("PADRAO", false))))
                .andExpect(status().isCreated());

        assertEquals(3, chamadasInflacao.get());
    }

    @Test
    void falhaSomenteNosEventosTambemApareceNoRelatorio() throws Exception {
        eventosFora = true;

        SimulacaoResponseDTO dto = ler(simular(UUID.randomUUID().toString()));

        assertTrue(dto.houveTimeoutDados());
        assertEquals(1, dto.avisos().size());
    }

    @Test
    void corsLiberaOFrontend() throws Exception {
        mockMvc.perform(options("/perfis/{id}/simulacoes", perfilId)
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "content-type,idempotency-key"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }

    @Test
    void excluirPerfilRemoveTambemAsSimulacoesAssociadas() throws Exception {
        SimulacaoResponseDTO simulacao = ler(simular(UUID.randomUUID().toString()));

        mockMvc.perform(delete("/perfis/{id}", perfilId))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/perfis/{id}", perfilId))
                .andExpect(status().isNotFound());

        mockMvc.perform(get("/simulacoes/{id}", simulacao.simulacaoId()))
                .andExpect(status().isNotFound());
    }

    @Test
    void corsPermiteExcluirPerfil() throws Exception {
        mockMvc.perform(options("/perfis/{id}", perfilId)
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "DELETE")
                        .header("Access-Control-Request-Headers", "content-type"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }

    // ---------- apoio ----------

    private MvcResult simular(String chave) throws Exception {
        return mockMvc.perform(post("/perfis/{id}/simulacoes", perfilId)
                        .header("Idempotency-Key", chave)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new SimulacaoRequestDTO("PADRAO", true))))
                .andReturn();
    }

    private MvcResult simularSemExcecao(String chave) {
        try {
            return simular(chave);
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    private SimulacaoResponseDTO ler(MvcResult resultado) {
        try {
            return objectMapper.readValue(resultado.getResponse().getContentAsString(), SimulacaoResponseDTO.class);
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }

    private static HttpServer servidor() throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.start();
        return server;
    }

    private static String url(HttpServer server) {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private static void responder(HttpExchange troca, int status, String json) throws IOException {
        byte[] corpo = json.getBytes(StandardCharsets.UTF_8);
        troca.getResponseHeaders().add("Content-Type", "application/json");
        troca.sendResponseHeaders(status, corpo.length);
        troca.getResponseBody().write(corpo);
        troca.close();
    }

    private static void pausar(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        }
    }
}
