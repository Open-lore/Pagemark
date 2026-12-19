package org.booklore.repository;

import org.booklore.model.entity.*;
import org.booklore.util.NameNormalizer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

public interface BookMetadataRepository extends JpaRepository<BookMetadataEntity, Long> {

    @Query("SELECT m FROM BookMetadataEntity m WHERE m.bookId IN :bookIds")
    List<BookMetadataEntity> getMetadataForBookIds(@Param("bookIds") List<Long> bookIds);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Transactional
    @Query("UPDATE BookMetadataEntity m SET m.coverUpdatedOn = :timestamp WHERE m.bookId = :bookId")
    void updateCoverTimestamp(@Param("bookId") Long bookId, @Param("timestamp") Instant timestamp);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Transactional
    @Query("UPDATE BookMetadataEntity m SET m.audiobookCoverUpdatedOn = :timestamp WHERE m.bookId = :bookId")
    void updateAudiobookCoverTimestamp(@Param("bookId") Long bookId, @Param("timestamp") Instant timestamp);

    List<BookMetadataEntity> findAllByAuthorsContaining(AuthorEntity author);

    List<BookMetadataEntity> findAllByCategoriesContaining(CategoryEntity category);

    List<BookMetadataEntity> findAllByMoodsContaining(MoodEntity mood);

    List<BookMetadataEntity> findAllByTagsContaining(TagEntity tag);

    List<BookMetadataEntity> findAllByNormalizedSeriesName(String normalizedSeriesName);

    default List<BookMetadataEntity> findAllBySeriesName(String seriesName) {
        String normalized = NameNormalizer.normalizeOrNull(seriesName);
        return normalized == null ? List.of() : findAllByNormalizedSeriesName(normalized);
    }

    List<BookMetadataEntity> findAllByNormalizedPublisher(String normalizedPublisher);

    default List<BookMetadataEntity> findAllByPublisher(String publisher) {
        String normalized = NameNormalizer.normalizeOrNull(publisher);
        return normalized == null ? List.of() : findAllByNormalizedPublisher(normalized);
    }

    List<BookMetadataEntity> findAllByLanguageIgnoreCase(String language);
}
