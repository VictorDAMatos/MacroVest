package br.edu.vault.api.repositorio;

import br.edu.vault.api.dominio.SimulacaoEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SimulacaoRepository extends JpaRepository<SimulacaoEntity, Long> {
    Optional<SimulacaoEntity> findByIdempotencyKey(String idempotencyKey);

    @Modifying(flushAutomatically = true)
    @Query("delete from SimulacaoEntity s where s.perfil.id = :perfilId")
    void deleteAllByPerfilId(@Param("perfilId") Long perfilId);
}