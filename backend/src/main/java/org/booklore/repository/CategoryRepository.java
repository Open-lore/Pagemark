package org.booklore.repository;

import org.booklore.model.entity.CategoryEntity;
import org.booklore.util.NameNormalizer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface CategoryRepository extends JpaRepository<CategoryEntity, Long> {

    Optional<CategoryEntity> findByNormalizedName(String normalizedName);

    default Optional<CategoryEntity> findByName(String name) {
        return findByNormalizedName(NameNormalizer.normalize(name));
    }
}
