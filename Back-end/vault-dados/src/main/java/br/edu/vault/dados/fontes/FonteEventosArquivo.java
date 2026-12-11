package br.edu.vault.dados.fontes;

import br.edu.vault.dados.dto.EventoCatalogoDTO;
import br.edu.vault.dados.dto.EventoInesperadoDTO;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Random;
import java.util.concurrent.ThreadLocalRandom;

@Component
@RequiredArgsConstructor
public class FonteEventosArquivo implements FonteDados<List<EventoInesperadoDTO>> {

    private final ObjectMapper objectMapper;

    @Override
    public List<EventoInesperadoDTO> obterDados() {
        return gerarEventosAleatorios(ThreadLocalRandom.current());
    }

    public List<EventoInesperadoDTO> obterDadosComSeed(Long seed) {
        Random random = (seed != null) ? new Random(seed) : ThreadLocalRandom.current();
        return gerarEventosAleatorios(random);
    }

    private List<EventoInesperadoDTO> gerarEventosAleatorios(Random random) {
        try (InputStream is = new ClassPathResource("fixtures/eventos.json").getInputStream()) {
            List<EventoCatalogoDTO> catalogo = objectMapper.readValue(is, new TypeReference<>() {});
            List<EventoInesperadoDTO> sorteados = new ArrayList<>();

            for (EventoCatalogoDTO item : catalogo) {
                // 1ª rodada de sorteio: concentrada entre os meses 1 e 6
                if (random.nextDouble() <= item.probabilidade()) {
                    sorteados.add(criarEventoSorteado(item, random, 1, 6));
                }

                // 2ª rodada de sorteio (recorrência): concentrada entre os meses 3 e 9
                if (random.nextDouble() <= (item.probabilidade() * 0.35)) {
                    sorteados.add(criarEventoSorteado(item, random, 3, 9));
                }
            }

            // Garante no mínimo 3 eventos distribuídos nos primeiros meses
            while (sorteados.size() < 3 && !catalogo.isEmpty()) {
                EventoCatalogoDTO item = catalogo.get(random.nextInt(catalogo.size()));
                sorteados.add(criarEventoSorteado(item, random, 1, 6));
            }

            sorteados.sort(Comparator.comparingInt(EventoInesperadoDTO::mesOcorrencia));
            return sorteados;
        } catch (IOException e) {
            throw new IllegalStateException("Falha ao ler catálogo de eventos em fixtures/eventos.json", e);
        }
    }

    private EventoInesperadoDTO criarEventoSorteado(
            EventoCatalogoDTO item, Random random, int mesMin, int mesMax
    ) {
        int mesSorteado = random.nextInt(mesMax - mesMin + 1) + mesMin;
        double valorBruto = item.valorMinimo()
                + (item.valorMaximo() - item.valorMinimo()) * random.nextDouble();
        double valorArredondado = BigDecimal.valueOf(valorBruto)
                .setScale(2, RoundingMode.HALF_UP)
                .doubleValue();

        return new EventoInesperadoDTO(
                mesSorteado,
                item.descricao(),
                        valorArredondado
                );
    }
}