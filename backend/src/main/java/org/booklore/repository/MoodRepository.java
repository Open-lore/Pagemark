package org.booklore.repository;

import org.booklore.model.entity.MoodEntity;
import org.booklore.util.NameNormalizer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface MoodRepository extends JpaRepository<MoodEntity, Long> {

    Optional<MoodEntity> findByNormalizedName(String normalizedName);

    default Optional<MoodEntity> findByName(String name) {
        return findByNormalizedName(NameNormalizer.normalize(name));
    }
}
