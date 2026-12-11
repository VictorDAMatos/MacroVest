package br.edu.vault.api.dominio;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "simulacoes")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SimulacaoEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "idempotency_key", unique = true)
    private String idempotencyKey;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "perfil_id", nullable = false)
    private PerfilEntity perfil;

    @Column(nullable = false)
    private String politicaAplicada;

    @Column
    private String cenarioAplicado;

    @Column(nullable = false)
    private int mesesSobrevivencia;

    @Column(nullable = false)
    private int diasAdicionais;

    @Column(nullable = false)
    private boolean houveTimeoutDados;

    @Column(nullable = false)
    private long tempoProcessamentoMs;

    // MEDIUMTEXT: 600 meses de projeção passam do limite de 64 KB do TEXT
    @Lob
    @Column(columnDefinition = "MEDIUMTEXT", nullable = false)
    private String evolucaoMensalJson;

    @Column(columnDefinition = "TEXT")
    private String avisosJson;

    @Column(columnDefinition = "MEDIUMTEXT")
    private String eventosJson;

    @Column(nullable = false, updatable = false)
    private LocalDateTime criadoEm;

    @PrePersist
    public void prePersist() {
        this.criadoEm = LocalDateTime.now();
    }
}