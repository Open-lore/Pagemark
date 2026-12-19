package org.booklore.repository;

import org.booklore.model.entity.TagEntity;
import org.booklore.util.NameNormalizer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface TagRepository extends JpaRepository<TagEntity, Long> {

    Optional<TagEntity> findByNormalizedName(String normalizedName);

    default Optional<TagEntity> findByName(String name) {
        return findByNormalizedName(NameNormalizer.normalize(name));
    }
}
