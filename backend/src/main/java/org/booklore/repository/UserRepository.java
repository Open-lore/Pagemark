package org.booklore.repository;

import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.enums.ProvisioningMethod;
import org.booklore.util.LoginNormalizer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface UserRepository extends JpaRepository<BookLoreUserEntity, Long>, UserRepositoryCustom {

    Optional<BookLoreUserEntity> findByNormalizedUsername(String normalizedUsername);

    default Optional<BookLoreUserEntity> findByUsername(String username) {
        return findByNormalizedUsername(LoginNormalizer.normalize(username));
    }

    Optional<BookLoreUserEntity> findByNormalizedEmail(String normalizedEmail);

    default Optional<BookLoreUserEntity> findByEmail(String email) {
        String normalized = LoginNormalizer.normalizeOrNull(email);
        return normalized == null ? Optional.empty() : findByNormalizedEmail(normalized);
    }

    long countByProvisioningMethod(ProvisioningMethod provisioningMethod);

    Optional<BookLoreUserEntity> findByOidcIssuerAndOidcSubject(String oidcIssuer, String oidcSubject);
}

