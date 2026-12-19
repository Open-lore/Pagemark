package org.booklore.repository;


import org.booklore.model.entity.KoreaderUserEntity;
import org.booklore.util.LoginNormalizer;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface KoreaderUserRepository extends JpaRepository<KoreaderUserEntity, Long> {
    Optional<KoreaderUserEntity> findByNormalizedUsername(String normalizedUsername);

    default Optional<KoreaderUserEntity> findByUsername(String username) {
        return findByNormalizedUsername(LoginNormalizer.normalize(username));
    }

    Optional<KoreaderUserEntity> findByBookLoreUserId(Long bookLoreUserId);
}
