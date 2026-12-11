package br.edu.vault.api.dominio;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "perfis")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PerfilEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String nome;

    @Column(nullable = false)
    private double rendaMensal;

    @Column(nullable = false)
    private double reservaTotal;

    @Column(nullable = false)
    private double despesasFixas;

    @Column(nullable = false)
    private double despesasVariaveis;

    @Column(nullable = false, columnDefinition = "DOUBLE DEFAULT 0")
    private double rendaFixaMensal;

    @Column(nullable = false, columnDefinition = "DOUBLE DEFAULT 0")
    private double rendaVariavelMensal;

    @Column(nullable = false, columnDefinition = "DOUBLE DEFAULT 0")
    private double despesasSensibilidadeCambioFixas;

    @Column(nullable = false, columnDefinition = "DOUBLE DEFAULT 0")
    private double despesasSensibilidadeCambioVariaveis;

    @Column(nullable = false, columnDefinition = "DOUBLE DEFAULT 0")
    private double despesasMoradiaFixas;

    @Column(nullable = false, columnDefinition = "DOUBLE DEFAULT 0")
    private double despesasMoradiaVariaveis;

    @Lob
    @Column(columnDefinition = "MEDIUMTEXT")
    private String detalhamentoCenarioJson;

    @OneToMany(mappedBy = "perfil", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
    @Builder.Default
    private List<DividaEntity> dividas = new ArrayList<>();

    @Column(nullable = false, updatable = false)
    private LocalDateTime criadoEm;

    @PrePersist
    public void prePersist() {
        this.criadoEm = LocalDateTime.now();
    }

    public void adicionarDivida(DividaEntity divida) {
        divida.setPerfil(this);
        this.dividas.add(divida);
    }
}