package org.booklore.model.entity;

import org.booklore.util.BookUtils;
import org.booklore.util.NameNormalizer;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.BatchSize;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.LazyGroup;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Entity
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@DynamicUpdate
@Table(name = "book_metadata")
@BatchSize(size = 20)
public class BookMetadataEntity {

    @Id
    @Column(name = "book_id")
    private Long bookId;

    @Column(name = "title", nullable = false)
    private String title;

    @Column(name = "subtitle")
    private String subtitle;

    @Column(name = "publisher")
    private String publisher;

    @Setter(AccessLevel.NONE)
    @Column(name = "normalized_publisher", length = 2000)
    private String normalizedPublisher;

    @Column(name = "published_date")
    private LocalDate publishedDate;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Column(name = "series_name")
    private String seriesName;

    @Setter(AccessLevel.NONE)
    @Column(name = "normalized_series_name", length = 2000)
    private String normalizedSeriesName;

    @Column(name = "series_number")
    private Float seriesNumber;

    @Column(name = "series_total")
    private Integer seriesTotal;

    @Column(name = "isbn_13", length = 13)
    private String isbn13;

    @Column(name = "isbn_10", length = 10)
    private String isbn10;

    @Column(name = "page_count")
    private Integer pageCount;

    @Column(name = "language", length = 10)
    private String language;

    @Column(name = "rating")
    private Double rating;

    @Column(name = "review_count")
    private Integer reviewCount;

    @Column(name = "cover_updated_on")
    private Instant coverUpdatedOn;

    @Column(name = "audiobook_cover_updated_on")
    private Instant audiobookCoverUpdatedOn;

    @Column(name = "amazon_rating")
    private Double amazonRating;

    @Column(name = "amazon_review_count")
    private Integer amazonReviewCount;

    @Column(name = "goodreads_rating")
    private Double goodreadsRating;

    @Column(name = "goodreads_review_count")
    private Integer goodreadsReviewCount;

    @Column(name = "hardcover_rating")
    private Double hardcoverRating;

    @Column(name = "hardcover_review_count")
    private Integer hardcoverReviewCount;

    @Column(name = "openlibrary_id", length = 100)
    private String openlibraryId;

    @Column(name = "asin", length = 10)
    private String asin;

    @Column(name = "goodreads_id", length = 100)
    private String goodreadsId;

    @Column(name = "hardcover_id", length = 100)
    private String hardcoverId;

    @Column(name = "hardcover_book_id", length = 100)
    private String hardcoverBookId;

    @Column(name = "google_id", length = 100)
    private String googleId;

    @Column(name = "comicvine_id", length = 100)
    private String comicvineId;

    @Column(name = "lubimyczytac_id", length = 100)
    private String lubimyczytacId;

    @Column(name = "lubimyczytac_rating")
    private Double lubimyczytacRating;

    @Column(name = "ranobedb_id", length = 100)
    private String ranobedbId;

    @Column(name = "ranobedb_rating")
    private Double ranobedbRating;

    @Column(name = "audible_id", length = 100)
    private String audibleId;

    @Column(name = "audible_rating")
    private Double audibleRating;

    @Column(name = "audible_review_count")
    private Integer audibleReviewCount;

    @Column(name = "applebooks_id", length = 100)
    private String applebooksId;

    @Column(name = "applebooks_rating")
    private Double applebooksRating;

    @Column(name = "applebooks_review_count")
    private Integer applebooksReviewCount;

    @Column(name = "douban_id", length = 100)
    private String doubanId;

    @Column(name = "douban_rating")
    private Double doubanRating;

    @Column(name = "douban_review_count")
    private Integer doubanReviewCount;

    @Column(name = "title_locked")
    @Builder.Default
    private Boolean titleLocked = Boolean.FALSE;

    @Column(name = "subtitle_locked")
    @Builder.Default
    private Boolean subtitleLocked = Boolean.FALSE;

    @Column(name = "publisher_locked")
    @Builder.Default
    private Boolean publisherLocked = Boolean.FALSE;

    @Column(name = "published_date_locked")
    @Builder.Default
    private Boolean publishedDateLocked = Boolean.FALSE;

    @Column(name = "description_locked")
    @Builder.Default
    private Boolean descriptionLocked = Boolean.FALSE;

    @Column(name = "isbn_13_locked")
    @Builder.Default
    private Boolean isbn13Locked = Boolean.FALSE;

    @Column(name = "isbn_10_locked")
    @Builder.Default
    private Boolean isbn10Locked = Boolean.FALSE;

    @Column(name = "openlibrary_id_locked")
    @Builder.Default
    private Boolean openlibraryIdLocked = Boolean.FALSE;

    @Column(name = "asin_locked")
    @Builder.Default
    private Boolean asinLocked = Boolean.FALSE;

    @Column(name = "page_count_locked")
    @Builder.Default
    private Boolean pageCountLocked = Boolean.FALSE;

    @Column(name = "language_locked")
    @Builder.Default
    private Boolean languageLocked = Boolean.FALSE;

    @Column(name = "amazon_rating_locked")
    @Builder.Default
    private Boolean amazonRatingLocked = Boolean.FALSE;

    @Column(name = "amazon_review_count_locked")
    @Builder.Default
    private Boolean amazonReviewCountLocked = Boolean.FALSE;

    @Column(name = "goodreads_rating_locked")
    @Builder.Default
    private Boolean goodreadsRatingLocked = Boolean.FALSE;

    @Column(name = "goodreads_review_count_locked")
    @Builder.Default
    private Boolean goodreadsReviewCountLocked = Boolean.FALSE;

    @Column(name = "hardcover_rating_locked")
    @Builder.Default
    private Boolean hardcoverRatingLocked = Boolean.FALSE;

    @Column(name = "hardcover_review_count_locked")
    @Builder.Default
    private Boolean hardcoverReviewCountLocked = Boolean.FALSE;

    @Column(name = "cover_locked")
    @Builder.Default
    private Boolean coverLocked = Boolean.FALSE;

    @Column(name = "audiobook_cover_locked")
    @Builder.Default
    private Boolean audiobookCoverLocked = Boolean.FALSE;

    @Column(name = "series_name_locked")
    @Builder.Default
    private Boolean seriesNameLocked = Boolean.FALSE;

    @Column(name = "series_number_locked")
    @Builder.Default
    private Boolean seriesNumberLocked = Boolean.FALSE;

    @Column(name = "series_total_locked")
    @Builder.Default
    private Boolean seriesTotalLocked = Boolean.FALSE;

    @Column(name = "authors_locked")
    @Builder.Default
    private Boolean authorsLocked = Boolean.FALSE;

    @Column(name = "categories_locked")
    @Builder.Default
    private Boolean categoriesLocked = Boolean.FALSE;

    @Column(name = "moods_locked")
    @Builder.Default
    private Boolean moodsLocked = Boolean.FALSE;

    @Column(name = "tags_locked")
    @Builder.Default
    private Boolean tagsLocked = Boolean.FALSE;

    @Column(name = "goodreads_id_locked")
    @Builder.Default
    private Boolean goodreadsIdLocked = Boolean.FALSE;

    @Column(name = "hardcover_id_locked")
    @Builder.Default
    private Boolean hardcoverIdLocked = Boolean.FALSE;

    @Column(name = "hardcover_book_id_locked")
    @Builder.Default
    private Boolean hardcoverBookIdLocked = Boolean.FALSE;

    @Column(name = "google_id_locked")
    @Builder.Default
    private Boolean googleIdLocked = Boolean.FALSE;

    @Column(name = "comicvine_id_locked")
    @Builder.Default
    private Boolean comicvineIdLocked = Boolean.FALSE;

    @Column(name = "lubimyczytac_id_locked")
    @Builder.Default
    private Boolean lubimyczytacIdLocked = Boolean.FALSE;

    @Column(name = "lubimyczytac_rating_locked")
    @Builder.Default
    private Boolean lubimyczytacRatingLocked = Boolean.FALSE;

    @Column(name = "ranobedb_id_locked")
    @Builder.Default
    private Boolean ranobedbIdLocked = Boolean.FALSE;

    @Column(name = "ranobedb_rating_locked")
    @Builder.Default
    private Boolean ranobedbRatingLocked = Boolean.FALSE;

    @Column(name = "audible_id_locked")
    @Builder.Default
    private Boolean audibleIdLocked = Boolean.FALSE;

    @Column(name = "audible_rating_locked")
    @Builder.Default
    private Boolean audibleRatingLocked = Boolean.FALSE;

    @Column(name = "audible_review_count_locked")
    @Builder.Default
    private Boolean audibleReviewCountLocked = Boolean.FALSE;

    @Column(name = "applebooks_id_locked")
    @Builder.Default
    private Boolean applebooksIdLocked = Boolean.FALSE;

    @Column(name = "applebooks_rating_locked")
    @Builder.Default
    private Boolean applebooksRatingLocked = Boolean.FALSE;

    @Column(name = "applebooks_review_count_locked")
    @Builder.Default
    private Boolean applebooksReviewCountLocked = Boolean.FALSE;

    @Column(name = "douban_id_locked")
    @Builder.Default
    private Boolean doubanIdLocked = Boolean.FALSE;

    @Column(name = "douban_rating_locked")
    @Builder.Default
    private Boolean doubanRatingLocked = Boolean.FALSE;

    @Column(name = "douban_review_count_locked")
    @Builder.Default
    private Boolean doubanReviewCountLocked = Boolean.FALSE;

    @Column(name = "narrator", length = 500)
    private String narrator;

    @Column(name = "abridged")
    private Boolean abridged;

    @Column(name = "reviews_locked")
    @Builder.Default
    private Boolean reviewsLocked = Boolean.FALSE;

    @Column(name = "narrator_locked")
    @Builder.Default
    private Boolean narratorLocked = Boolean.FALSE;

    @Column(name = "abridged_locked")
    @Builder.Default
    private Boolean abridgedLocked = Boolean.FALSE;

    @Basic(fetch = FetchType.LAZY)
    @LazyGroup("embedding")
    @Column(name = "embedding_vector", columnDefinition = "TEXT")
    private String embeddingVector;

    @Column(name = "embedding_updated_at")
    private Instant embeddingUpdatedAt;

    @Basic(fetch = FetchType.LAZY)
    @LazyGroup("heavyText")
    @Column(name = "search_text", columnDefinition = "TEXT")
    private String searchText;

    @Column(name = "age_rating")
    private Integer ageRating;

    @Column(name = "content_rating", length = 20)
    private String contentRating;

    @Column(name = "age_rating_locked")
    @Builder.Default
    private Boolean ageRatingLocked = Boolean.FALSE;

    @Column(name = "content_rating_locked")
    @Builder.Default
    private Boolean contentRatingLocked = Boolean.FALSE;

    @PrePersist
    @PreUpdate
    void computeDerivedFields() {
        updateSearchText();
        normalizedSeriesName = NameNormalizer.normalizeOrNull(seriesName);
        normalizedPublisher = NameNormalizer.normalizeOrNull(publisher);
    }

    public void updateSearchText() {
        trimStringFields();
        this.searchText = BookUtils.buildSearchText(this);
    }

    private void trimStringFields() {
        this.title = trimOrNull(this.title);
        this.subtitle = trimOrNull(this.subtitle);
        this.publisher = trimOrNull(this.publisher);
        this.seriesName = trimOrNull(this.seriesName);
        this.language = trimOrNull(this.language);
        this.isbn13 = trimOrNull(this.isbn13);
        this.isbn10 = trimOrNull(this.isbn10);
        this.openlibraryId = trimOrNull(this.openlibraryId);
        this.asin = trimOrNull(this.asin);
        this.goodreadsId = trimOrNull(this.goodreadsId);
        this.hardcoverId = trimOrNull(this.hardcoverId);
        this.hardcoverBookId = trimOrNull(this.hardcoverBookId);
        this.googleId = trimOrNull(this.googleId);
        this.comicvineId = trimOrNull(this.comicvineId);
        this.lubimyczytacId = trimOrNull(this.lubimyczytacId);
        this.ranobedbId = trimOrNull(this.ranobedbId);
        this.audibleId = trimOrNull(this.audibleId);
        this.applebooksId = trimOrNull(this.applebooksId);
        this.doubanId = trimOrNull(this.doubanId);
        this.contentRating = trimOrNull(this.contentRating);
        this.narrator = trimOrNull(this.narrator);
    }

    private static String trimOrNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    @OneToOne(fetch = FetchType.LAZY)
    @MapsId
    @JoinColumn(name = "book_id")
    @JsonIgnore
    private BookEntity book;

    @OneToOne(mappedBy = "bookMetadata", cascade = {CascadeType.PERSIST, CascadeType.MERGE}, fetch = FetchType.LAZY)
    private ComicMetadataEntity comicMetadata;

    @ManyToMany(fetch = FetchType.LAZY, cascade = {CascadeType.PERSIST, CascadeType.MERGE})
    @JoinTable(
            name = "book_metadata_author_mapping",
            joinColumns = @JoinColumn(name = "book_id"),
            inverseJoinColumns = @JoinColumn(name = "author_id"))
    @BatchSize(size = 20)
    @OrderColumn(name = "sort_order")
    @Builder.Default
    private List<AuthorEntity> authors = new ArrayList<>();

    @ManyToMany(fetch = FetchType.LAZY, cascade = {CascadeType.PERSIST, CascadeType.MERGE})
    @JoinTable(
            name = "book_metadata_category_mapping",
            joinColumns = @JoinColumn(name = "book_id"),
            inverseJoinColumns = @JoinColumn(name = "category_id")
    )
    @BatchSize(size = 20)
    @Builder.Default
    private Set<CategoryEntity> categories = new HashSet<>();

    @ManyToMany(fetch = FetchType.LAZY, cascade = {CascadeType.PERSIST, CascadeType.MERGE})
    @JoinTable(
            name = "book_metadata_mood_mapping",
            joinColumns = @JoinColumn(name = "book_id"),
            inverseJoinColumns = @JoinColumn(name = "mood_id")
    )
    @BatchSize(size = 20)
    @Builder.Default
    private Set<MoodEntity> moods = new HashSet<>();

    @ManyToMany(fetch = FetchType.LAZY, cascade = {CascadeType.PERSIST, CascadeType.MERGE})
    @JoinTable(
            name = "book_metadata_tag_mapping",
            joinColumns = @JoinColumn(name = "book_id"),
            inverseJoinColumns = @JoinColumn(name = "tag_id")
    )
    @BatchSize(size = 20)
    @Builder.Default
    private Set<TagEntity> tags = new HashSet<>();

    @OneToMany(mappedBy = "bookMetadata", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @BatchSize(size = 20)
    @Builder.Default
    private Set<BookReviewEntity> reviews = new HashSet<>();

    public void applyLockToAllFields(boolean lock) {
        this.titleLocked = lock;
        this.subtitleLocked = lock;
        this.publisherLocked = lock;
        this.publishedDateLocked = lock;
        this.descriptionLocked = lock;
        this.isbn13Locked = lock;
        this.isbn10Locked = lock;
        this.openlibraryIdLocked = lock;
        this.asinLocked = lock;
        this.pageCountLocked = lock;
        this.languageLocked = lock;
        this.coverLocked = lock;
        this.audiobookCoverLocked = lock;
        this.seriesNameLocked = lock;
        this.seriesNumberLocked = lock;
        this.seriesTotalLocked = lock;
        this.authorsLocked = lock;
        this.categoriesLocked = lock;
        this.moodsLocked = lock;
        this.tagsLocked = lock;
        this.amazonRatingLocked = lock;
        this.amazonReviewCountLocked = lock;
        this.goodreadsRatingLocked = lock;
        this.goodreadsReviewCountLocked = lock;
        this.hardcoverRatingLocked = lock;
        this.hardcoverReviewCountLocked = lock;
        this.lubimyczytacRatingLocked = lock;
        this.comicvineIdLocked = lock;
        this.goodreadsIdLocked = lock;
        this.hardcoverIdLocked = lock;
        this.hardcoverBookIdLocked = lock;
        this.googleIdLocked = lock;
        this.lubimyczytacIdLocked = lock;
        this.ranobedbIdLocked = lock;
        this.ranobedbRatingLocked = lock;
        this.audibleIdLocked = lock;
        this.audibleRatingLocked = lock;
        this.audibleReviewCountLocked = lock;
        this.applebooksIdLocked = lock;
        this.applebooksRatingLocked = lock;
        this.applebooksReviewCountLocked = lock;
        this.doubanIdLocked = lock;
        this.doubanRatingLocked = lock;
        this.doubanReviewCountLocked = lock;
        this.reviewsLocked = lock;
        this.narratorLocked = lock;
        this.abridgedLocked = lock;
        this.ageRatingLocked = lock;
        this.contentRatingLocked = lock;
        if (this.comicMetadata != null) {
            this.comicMetadata.applyLockToAllFields(lock);
        }
    }

    public boolean areAllFieldsLocked() {
        return Boolean.TRUE.equals(this.titleLocked)
                && Boolean.TRUE.equals(this.subtitleLocked)
                && Boolean.TRUE.equals(this.publisherLocked)
                && Boolean.TRUE.equals(this.publishedDateLocked)
                && Boolean.TRUE.equals(this.descriptionLocked)
                && Boolean.TRUE.equals(this.isbn13Locked)
                && Boolean.TRUE.equals(this.isbn10Locked)
                && Boolean.TRUE.equals(this.openlibraryIdLocked)
                && Boolean.TRUE.equals(this.asinLocked)
                && Boolean.TRUE.equals(this.pageCountLocked)
                && Boolean.TRUE.equals(this.languageLocked)
                && Boolean.TRUE.equals(this.coverLocked)
                && Boolean.TRUE.equals(this.audiobookCoverLocked)
                && Boolean.TRUE.equals(this.seriesNameLocked)
                && Boolean.TRUE.equals(this.seriesNumberLocked)
                && Boolean.TRUE.equals(this.seriesTotalLocked)
                && Boolean.TRUE.equals(this.authorsLocked)
                && Boolean.TRUE.equals(this.categoriesLocked)
                && Boolean.TRUE.equals(this.moodsLocked)
                && Boolean.TRUE.equals(this.tagsLocked)
                && Boolean.TRUE.equals(this.amazonRatingLocked)
                && Boolean.TRUE.equals(this.amazonReviewCountLocked)
                && Boolean.TRUE.equals(this.goodreadsRatingLocked)
                && Boolean.TRUE.equals(this.goodreadsReviewCountLocked)
                && Boolean.TRUE.equals(this.hardcoverRatingLocked)
                && Boolean.TRUE.equals(this.hardcoverReviewCountLocked)
                && Boolean.TRUE.equals(this.lubimyczytacRatingLocked)
                && Boolean.TRUE.equals(this.goodreadsIdLocked)
                && Boolean.TRUE.equals(this.comicvineIdLocked)
                && Boolean.TRUE.equals(this.hardcoverIdLocked)
                && Boolean.TRUE.equals(this.hardcoverBookIdLocked)
                && Boolean.TRUE.equals(this.googleIdLocked)
                && Boolean.TRUE.equals(this.lubimyczytacIdLocked)
                && Boolean.TRUE.equals(this.ranobedbIdLocked)
                && Boolean.TRUE.equals(this.ranobedbRatingLocked)
                && Boolean.TRUE.equals(this.audibleIdLocked)
                && Boolean.TRUE.equals(this.audibleRatingLocked)
                && Boolean.TRUE.equals(this.audibleReviewCountLocked)
                && Boolean.TRUE.equals(this.applebooksIdLocked)
                && Boolean.TRUE.equals(this.applebooksRatingLocked)
                && Boolean.TRUE.equals(this.applebooksReviewCountLocked)
                && Boolean.TRUE.equals(this.doubanIdLocked)
                && Boolean.TRUE.equals(this.doubanRatingLocked)
                && Boolean.TRUE.equals(this.doubanReviewCountLocked)
                && Boolean.TRUE.equals(this.reviewsLocked)
                && Boolean.TRUE.equals(this.narratorLocked)
                && Boolean.TRUE.equals(this.abridgedLocked)
                && Boolean.TRUE.equals(this.ageRatingLocked)
                && Boolean.TRUE.equals(this.contentRatingLocked)
                && (this.comicMetadata == null || this.comicMetadata.areAllFieldsLocked())
                ;
    }
}
