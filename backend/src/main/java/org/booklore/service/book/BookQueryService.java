package org.booklore.service.book;

import lombok.RequiredArgsConstructor;
import org.booklore.app.specification.AppBookSpecification;
import org.booklore.mapper.v2.BookMapperV2;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.BookRecommendationLite;
import org.booklore.model.dto.ComicMetadata;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.repository.BookRepository;
import org.booklore.repository.UserContentRestrictionRepository;
import org.booklore.security.policy.ContentRestrictionSpecification;
import org.booklore.service.browse.BookFilterSpecification;
import org.booklore.service.restriction.ContentRestrictionService;
import org.booklore.util.BookUtils;
import org.hibernate.Hibernate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;
import java.time.Instant;

@RequiredArgsConstructor
@Service
@Transactional(readOnly = true)
public class BookQueryService {

    private final BookRepository bookRepository;
    private final BookMapperV2 bookMapperV2;
    private final ContentRestrictionService contentRestrictionService;
    private final UserContentRestrictionRepository restrictionRepository;

    public List<Book> getAllBooks(boolean includeDescription, boolean stripForListView) {
        List<BookEntity> books = bookRepository.findAllWithMetadata();
        return mapBooksToDto(books, includeDescription, null, stripForListView);
    }

    public List<Book> getAllBooksByLibraryIds(Set<Long> libraryIds, boolean includeDescription, boolean StripForListView, Long userId) {
        List<BookEntity> books = bookRepository.findAllWithMetadataByLibraryIds(libraryIds);
        books = contentRestrictionService.applyRestrictions(books, userId);
        return mapBooksToDto(books, includeDescription, userId, StripForListView);
    }

    public Page<Book> getAllBooksPaged(Pageable pageable) {
        Page<BookEntity> page = bookRepository.findAllWithMetadataPage(pageable);
        return page.map(book -> mapBookToDto(book, false, null, true));
    }

    public Page<Book> getAllBooksByLibraryIdsPaged(Collection<Long> libraryIds, Long userId, Pageable pageable) {
        return findBooksPaged(visibleBooks(libraryIds, userId), pageable, userId);
    }

    private interface BookIdProjection {
        Long getId();
    }

    public Page<Book> findBooksPaged(Specification<BookEntity> spec, Pageable pageable, Long userId) {
        Page<BookIdProjection> page = bookRepository.findBy(spec,
                query -> query.as(BookIdProjection.class).page(pageable));
        Map<Long, BookEntity> booksById = bookRepository
                .findAllWithMetadataByIds(page.getContent().stream().map(BookIdProjection::getId).collect(Collectors.toSet()))
                .stream()
                .collect(Collectors.toMap(BookEntity::getId, book -> book));
        List<Book> dtos = page.getContent().stream()
                .map(book -> booksById.get(book.getId()))
                .filter(Objects::nonNull)
                .map(book -> mapBookToDto(book, false, userId, true))
                .toList();
        return new PageImpl<>(dtos, pageable, page.getTotalElements());
    }

    public List<Book> findBooks(Specification<BookEntity> spec, Long userId) {
        List<BookEntity> matches = bookRepository.findAll(spec);
        Map<Long, BookEntity> booksById = bookRepository
                .findAllWithMetadataByIds(matches.stream().map(BookEntity::getId).collect(Collectors.toSet()))
                .stream()
                .collect(Collectors.toMap(BookEntity::getId, book -> book));
        return matches.stream()
                .map(book -> booksById.get(book.getId()))
                .filter(Objects::nonNull)
                .map(book -> mapBookToDto(book, false, userId, true))
                .toList();
    }

    private Specification<BookEntity> visibleBooks(Collection<Long> libraryIds, Long userId) {
        Specification<BookEntity> inLibraries = (root, query, cb) ->
                libraryIds == null || libraryIds.isEmpty()
                        ? cb.disjunction()
                        : root.get("library").get("id").in(libraryIds);
        return BookFilterSpecification.notDeleted()
                .and(inLibraries)
                .and(ContentRestrictionSpecification.from(restrictionRepository.findByUserId(userId)));
    }

    public List<BookEntity> getAllFullBookEntitiesBatch(Pageable pageable) {
        List<BookEntity> books = bookRepository.findAllFullBooksBatch(pageable);
        for (BookEntity book : books) {
            if (book.getMetadata() != null) {
                Hibernate.initialize(book.getMetadata().getAuthors());
                Hibernate.initialize(book.getMetadata().getCategories());
            }
        }
        return books;
    }

    public long countAllNonDeleted() {
        return bookRepository.countNonDeleted();
    }

    public List<BookEntity> findAllWithMetadataByIds(Set<Long> bookIds) {
        return bookRepository.findAllWithMetadataByIds(bookIds);
    }

    public List<Book> mapEntitiesToDto(List<BookEntity> entities, boolean includeDescription, Long userId) {
        return mapBooksToDto(entities, includeDescription, userId, !includeDescription);
    }

    public List<BookEntity> getAllFullBookEntities() {
        return bookRepository.findAllFullBooks();
    }

    public List<BookEntity> getAllFullBookEntitiesWithFiles() {
        return bookRepository.findAllFullBooksWithFiles();
    }

    @Transactional
    public void saveAll(List<BookEntity> books) {
        bookRepository.saveAll(books);
    }

    @Transactional
    public void compareAndSaveEmbeddings(Map<Long, String> embeddingJsonByBookId) {
        List<BookEntity> books = bookRepository.findAllWithMetadataByIds(new HashSet<>(embeddingJsonByBookId.keySet()));
        for (BookEntity book : books) {
            String embeddingJson = embeddingJsonByBookId.get(book.getId());
            if (embeddingJson != null && book.getMetadata() != null) {
                if (!Objects.equals(book.getMetadata().getEmbeddingVector(), embeddingJson)) {
                    book.getMetadata().setEmbeddingVector(embeddingJson);
                    book.getMetadata().setEmbeddingUpdatedAt(Instant.now());
                }
            }
        }
    }

    @Transactional
    public void saveRecommendationsInBatches(Map<Long, Set<BookRecommendationLite>> recommendations, int batchSize) {
        List<Long> bookIds = new ArrayList<>(recommendations.keySet());
        for (int i = 0; i < bookIds.size(); i += batchSize) {
            List<Long> batchIds = bookIds.subList(i, Math.min(i + batchSize, bookIds.size()));
            List<BookEntity> batch = bookRepository.findAllById(batchIds);
            for (BookEntity book : batch) {
                Set<BookRecommendationLite> recs = recommendations.get(book.getId());
                if (recs != null) {
                    book.setSimilarBooksJson(recs);
                }
            }
            bookRepository.saveAll(batch);
        }
    }

    private List<Book> mapBooksToDto(List<BookEntity> books, boolean includeDescription, Long userId, boolean stripForListView) {
        return books.stream()
                .map(book -> mapBookToDto(book, includeDescription, userId, stripForListView))
                .toList();
    }

    private Book mapBookToDto(BookEntity bookEntity, boolean includeDescription, Long userId, boolean stripForListView) {
        Book dto = bookMapperV2.toDTO(bookEntity);

        if (includeDescription && dto.getMetadata() != null && bookEntity.getMetadata() != null) {
            dto.getMetadata().setDescription(bookEntity.getMetadata().getDescription());
        }

        if (dto.getShelves() != null && userId != null) {
            dto.setShelves(BookUtils.filterShelvesByUserId(dto.getShelves(), userId));
        }

        if (stripForListView) {
            stripFieldsForListView(dto);
        }

        return dto;
    }

    private void stripFieldsForListView(Book dto) {
        dto.setLibraryPath(null);

        BookMetadata m = dto.getMetadata();
        if (m != null) {
            // Strip lock flags
            m.setTitleLocked(null);
            m.setSubtitleLocked(null);
            m.setPublisherLocked(null);
            m.setPublishedDateLocked(null);
            m.setDescriptionLocked(null);
            m.setSeriesNameLocked(null);
            m.setSeriesNumberLocked(null);
            m.setSeriesTotalLocked(null);
            m.setIsbn13Locked(null);
            m.setIsbn10Locked(null);
            m.setOpenlibraryIdLocked(null);
            m.setAsinLocked(null);
            m.setGoodreadsIdLocked(null);
            m.setComicvineIdLocked(null);
            m.setHardcoverIdLocked(null);
            m.setHardcoverBookIdLocked(null);
            m.setDoubanIdLocked(null);
            m.setGoogleIdLocked(null);
            m.setPageCountLocked(null);
            m.setLanguageLocked(null);
            m.setAmazonRatingLocked(null);
            m.setAmazonReviewCountLocked(null);
            m.setGoodreadsRatingLocked(null);
            m.setGoodreadsReviewCountLocked(null);
            m.setHardcoverRatingLocked(null);
            m.setHardcoverReviewCountLocked(null);
            m.setDoubanRatingLocked(null);
            m.setDoubanReviewCountLocked(null);
            m.setLubimyczytacIdLocked(null);
            m.setLubimyczytacRatingLocked(null);
            m.setRanobedbIdLocked(null);
            m.setRanobedbRatingLocked(null);
            m.setAudibleIdLocked(null);
            m.setAudibleRatingLocked(null);
            m.setAudibleReviewCountLocked(null);
            m.setApplebooksIdLocked(null);
            m.setApplebooksRatingLocked(null);
            m.setApplebooksReviewCountLocked(null);
            m.setExternalUrlLocked(null);
            m.setCoverLocked(null);
            m.setAudiobookCoverLocked(null);
            m.setAuthorsLocked(null);
            m.setCategoriesLocked(null);
            m.setMoodsLocked(null);
            m.setTagsLocked(null);
            m.setReviewsLocked(null);
            m.setNarratorLocked(null);
            m.setAbridgedLocked(null);
            m.setAgeRatingLocked(null);
            m.setContentRatingLocked(null);

            // Strip external IDs
            m.setOpenlibraryId(null);
            m.setAsin(null);
            m.setGoodreadsId(null);
            m.setComicvineId(null);
            m.setHardcoverId(null);
            m.setHardcoverBookId(null);
            m.setGoogleId(null);
            m.setLubimyczytacId(null);
            m.setRanobedbId(null);
            m.setAudibleId(null);
            m.setDoubanId(null);
            m.setApplebooksId(null);

            // Strip unused detail fields
            m.setSeriesTotal(null);
            m.setAbridged(null);
            m.setExternalUrl(null);
            m.setThumbnailUrl(null);
            m.setProvider(null);
            if (m.getAudiobookMetadata() != null) {
                m.getAudiobookMetadata().setChapters(null);
            }
            m.setBookReviews(null);

            // Strip empty metadata collections
            if (m.getMoods() != null && m.getMoods().isEmpty()) m.setMoods(null);
            if (m.getTags() != null && m.getTags().isEmpty()) m.setTags(null);
            if (m.getAuthors() != null && m.getAuthors().isEmpty()) m.setAuthors(null);
            if (m.getCategories() != null && m.getCategories().isEmpty()) m.setCategories(null);

            // Strip ComicMetadata fields
            ComicMetadata cm = m.getComicMetadata();
            if (cm != null) {
                // Strip comic lock flags
                cm.setIssueNumberLocked(null);
                cm.setVolumeNameLocked(null);
                cm.setVolumeNumberLocked(null);
                cm.setStoryArcLocked(null);
                cm.setStoryArcNumberLocked(null);
                cm.setAlternateSeriesLocked(null);
                cm.setAlternateIssueLocked(null);
                cm.setImprintLocked(null);
                cm.setFormatLocked(null);
                cm.setBlackAndWhiteLocked(null);
                cm.setMangaLocked(null);
                cm.setReadingDirectionLocked(null);
                cm.setWebLinkLocked(null);
                cm.setNotesLocked(null);
                cm.setCreatorsLocked(null);
                cm.setPencillersLocked(null);
                cm.setInkersLocked(null);
                cm.setColoristsLocked(null);
                cm.setLetterersLocked(null);
                cm.setCoverArtistsLocked(null);
                cm.setEditorsLocked(null);
                cm.setCharactersLocked(null);
                cm.setTeamsLocked(null);
                cm.setLocationsLocked(null);

                // Strip non-filter detail fields
                cm.setIssueNumber(null);
                cm.setVolumeName(null);
                cm.setVolumeNumber(null);
                cm.setStoryArc(null);
                cm.setStoryArcNumber(null);
                cm.setAlternateSeries(null);
                cm.setAlternateIssue(null);
                cm.setImprint(null);
                cm.setFormat(null);
                cm.setBlackAndWhite(null);
                cm.setManga(null);
                cm.setReadingDirection(null);
                cm.setWebLink(null);
                cm.setNotes(null);
            }
        }

        // Strip empty book-level collections
        if (dto.getAlternativeFormats() != null && dto.getAlternativeFormats().isEmpty()) dto.setAlternativeFormats(null);
        if (dto.getSupplementaryFiles() != null && dto.getSupplementaryFiles().isEmpty()) dto.setSupplementaryFiles(null);
    }
}