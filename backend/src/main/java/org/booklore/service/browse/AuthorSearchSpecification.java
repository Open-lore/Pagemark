package org.booklore.service.browse;

import org.booklore.model.entity.AuthorEntity;
import org.booklore.util.NameNormalizer;
import org.springframework.data.jpa.domain.Specification;

import java.util.Locale;

public final class AuthorSearchSpecification {

    private AuthorSearchSpecification() {
    }

    public static Specification<AuthorEntity> matching(String query) {
        String pattern = "%" + query.trim().toLowerCase(Locale.ROOT) + "%";
        String normalizedPattern = "%" + NameNormalizer.normalize(query) + "%";
        return (root, criteriaQuery, cb) -> cb.or(
                cb.like(root.get("normalizedName"), normalizedPattern),
                cb.like(cb.lower(root.get("asin")), pattern));
    }
}
