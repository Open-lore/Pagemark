package org.booklore.service.browse;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.booklore.BookloreApplication;
import org.booklore.browse.SortParser;
import org.booklore.browse.SortTerm;
import org.booklore.model.entity.AuthorEntity;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.CategoryEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.entity.UserBookProgressEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.ReadStatus;
import org.booklore.repository.BookRepository;
import org.booklore.service.task.TaskCronService;
import org.booklore.test.DatabaseTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

@DatabaseTest
@SpringBootTest(classes = BookloreApplication.class)
@Transactional
@TestPropertySource(properties = {
        "app.path-config=build/tmp/test-config",
        "app.bookdrop-folder=build/tmp/test-bookdrop",
        "spring.main.allow-bean-definition-overriding=true",
        "spring.task.scheduling.enabled=false",
        "app.task.scan-library-cron=*/1 * * * * *",
        "app.task.process-bookdrop-cron=*/1 * * * * *",
        "app.features.oidc-enabled=false"
})
@Import(BookBrowseRegistryTest.TestConfig.class)
class BookBrowseRegistryTest {

    @Autowired
    private BookRepository bookRepository;
    @Autowired
    private BookSortRegistry sortRegistry;
    @Autowired
    private BookFacetRegistry facetRegistry;

    @PersistenceContext
    private EntityManager em;

    private BookLoreUserEntity user;
    private LibraryEntity library;
    private LibraryPathEntity libraryPath;
    private final Map<String, CategoryEntity> categories = new HashMap<>();
    private final Map<String, AuthorEntity> authors = new HashMap<>();

    @TestConfiguration
    public static class TestConfig {
        @Bean
        @Primary
        public TaskCronService taskCronService() {
            return org.mockito.Mockito.mock(TaskCronService.class);
        }
    }

    @BeforeEach
    void seed() {
        user = BookLoreUserEntity.builder().username("reader").passwordHash("x").name("Reader").build();
        em.persist(user);
        library = LibraryEntity.builder().name("Lib").icon("book").watch(false)
                .formatPriority(List.of(BookFileType.EPUB)).build();
        em.persist(library);
        libraryPath = LibraryPathEntity.builder().library(library).path("/p").build();
        em.persist(libraryPath);
    }

    private BookEntity book(String title) {
        return book(title, null, null, Instant.now(), List.of(), List.of(), null);
    }

    private BookEntity book(String title, String seriesName, Float seriesNumber, Instant addedOn,
                            List<String> categoryNames, List<String> authorNames, String isbn13) {
        BookEntity bookEntity = BookEntity.builder()
                .library(library).libraryPath(libraryPath).addedOn(addedOn).deleted(false).build();
        em.persist(bookEntity);
        BookMetadataEntity metadata = BookMetadataEntity.builder()
                .book(bookEntity).title(title).seriesName(seriesName).seriesNumber(seriesNumber)
                .isbn13(isbn13).publishedDate(LocalDate.of(2020, 1, 1)).build();
        metadata.setCategories(categoryNames.stream().map(this::category).collect(Collectors.toSet()));
        metadata.setAuthors(authorNames.stream().map(this::author).toList());
        em.persist(metadata);
        bookEntity.setMetadata(metadata);
        return bookEntity;
    }

    private void progress(BookEntity book, BookLoreUserEntity forUser, Integer personalRating,
                          ReadStatus status, Float epubPercent, Float pdfPercent) {
        UserBookProgressEntity p = UserBookProgressEntity.builder()
                .user(forUser).book(book).personalRating(personalRating).readStatus(status)
                .epubProgressPercent(epubPercent).pdfProgressPercent(pdfPercent)
                .lastReadTime(Instant.now()).build();
        em.persist(p);
    }

    private CategoryEntity category(String name) {
        return categories.computeIfAbsent(name, n -> {
            CategoryEntity e = CategoryEntity.builder().name(n).build();
            em.persist(e);
            return e;
        });
    }

    private AuthorEntity author(String name) {
        return authors.computeIfAbsent(name, n -> {
            AuthorEntity e = AuthorEntity.builder().name(n).build();
            e.computeSortName();
            em.persist(e);
            return e;
        });
    }

    private List<Long> sortedIds(String sortString, Long userId) {
        List<SortTerm> terms = SortParser.parse(sortString, sortRegistry.registry().keys());
        Specification<BookEntity> spec = (root, query, cb) -> {
            query.orderBy(sortRegistry.registry().toOrders(terms, root, query, cb, userId, null));
            return cb.conjunction();
        };
        return bookRepository.findAll(spec).stream().map(BookEntity::getId).toList();
    }

    private Set<Long> facetIds(String facet, List<String> values, Long userId) {
        return bookRepository.findAll(facetRegistry.registry().find(facet).filter().matching(values, new BrowseScope(userId, true, Set.of(), null))).stream()
                .map(BookEntity::getId).collect(Collectors.toSet());
    }

    // ---- sorts ----

    @Test
    void titleAscendingAndDescending() {
        Long a = book("Alpha").getId();
        Long b = book("Bravo").getId();
        Long c = book("Charlie").getId();
        em.flush();
        assertThat(sortedIds("title", user.getId())).containsExactly(a, b, c);
        assertThat(sortedIds("-title", user.getId())).containsExactly(c, b, a);
    }

    @Test
    void authorAscendingAndDescending() {
        Long a = book("Alpha", null, null, Instant.now(), List.of(), List.of("Ned McDodd"), null).getId();
        Long b = book("Bravo", null, null, Instant.now(), List.of(), List.of("Sally O'Malley"), null).getId();
        Long c = book("Charlie", null, null, Instant.now(), List.of(), List.of("Haily Yelp"), null).getId();
        em.flush();
        assertThat(sortedIds("authorName", user.getId())).containsExactly(c, a, b);
        assertThat(sortedIds("-authorName", user.getId())).containsExactly(b, a, c);
    }

    @Test
    void emptyAuthorAscendingAndDescending() {
        Long a = book("Alpha", null, null, Instant.now(), List.of(), List.of(), null).getId();
        Long b = book("Bravo", null, null, Instant.now(), List.of(), List.of("Sally O'Malley"), null).getId();
        Long c = book("Charlie", null, null, Instant.now(), List.of(), List.of("Haily Yelp"), null).getId();
        em.flush();
        assertThat(sortedIds("authorName", user.getId())).containsExactly(c, b, a);
        assertThat(sortedIds("-authorName", user.getId())).containsExactly(b, c, a);
    }

    @Test
    void multiAuthorAscendingAndDescending() {
        Long a = book("Alpha", null, null, Instant.now(), List.of(), List.of("Ned McDodd", "Euchariah Who"), null).getId();
        Long b = book("Bravo", null, null, Instant.now(), List.of(), List.of("Sally O'Malley", "Axl"), null).getId();
        Long c = book("Charlie", null, null, Instant.now(), List.of(), List.of("Haily Yelp"), null).getId();
        em.flush();

        // Books with multiple authors sort by their first credited author.
        assertThat(sortedIds("authorName", user.getId())).containsExactly(c, a, b);
        assertThat(sortedIds("-authorName", user.getId())).containsExactly(b, a, c);
    }

    @Test
    void authorSortNameAscendingAndDescending() {
        Long a = book("Alpha", null, null, Instant.now(), List.of(), List.of("Red McDodd"), null).getId();
        Long b = book("Bravo", null, null, Instant.now(), List.of(), List.of("Sally O'Malley"), null).getId();
        Long c = book("Charlie", null, null, Instant.now(), List.of(), List.of("Haily Yelp"), null).getId();
        em.flush();
        assertThat(sortedIds("authorSortName", user.getId())).containsExactly(a, b, c);
        assertThat(sortedIds("-authorSortName", user.getId())).containsExactly(c, b, a);
    }

    @Test
    void idTiebreakerOrdersEqualKeysById() {
        Long first = book("Same").getId();
        Long second = book("Same").getId();
        em.flush();
        assertThat(sortedIds("title", user.getId())).containsExactly(first, second);
    }

    @Test
    void addedOnSorts() {
        Long older = book("Old", null, null, Instant.parse("2020-01-01T00:00:00Z"), List.of(), List.of(), null).getId();
        Long newer = book("New", null, null, Instant.parse("2024-01-01T00:00:00Z"), List.of(), List.of(), null).getId();
        em.flush();
        assertThat(sortedIds("addedOn", user.getId())).containsExactly(older, newer);
        assertThat(sortedIds("-addedOn", user.getId())).containsExactly(newer, older);
    }

    @Test
    void perUserPersonalRatingSorts() {
        BookEntity low = book("Low");
        BookEntity high = book("High");
        progress(low, user, 3, ReadStatus.READ, null, null);
        progress(high, user, 7, ReadStatus.READ, null, null);
        em.flush();
        assertThat(sortedIds("personalRating", user.getId())).containsExactly(low.getId(), high.getId());
    }

    @Test
    void perUserSortIgnoresOtherUsersProgress() {
        BookLoreUserEntity other = BookLoreUserEntity.builder().username("other").passwordHash("x").name("Other").build();
        em.persist(other);
        BookEntity book = book("Rated");
        progress(book, other, 9, ReadStatus.READ, null, null);
        em.flush();
        // The requesting user has no progress row, so the rating is null, not 9.
        List<Long> byRating = sortedIds("-personalRating", user.getId());
        assertThat(byRating).containsExactly(book.getId());
    }

    @Test
    void readingProgressUsesGreatestOfPercentFields() {
        BookEntity half = book("Half");
        BookEntity nearlyDone = book("NearlyDone");
        progress(half, user, null, ReadStatus.READING, 0.5f, null);
        progress(nearlyDone, user, null, ReadStatus.READING, null, 0.9f);
        em.flush();
        assertThat(sortedIds("-readingProgress", user.getId())).containsExactly(nearlyDone.getId(), half.getId());
    }

    @Test
    void doubanRatingAndReviewCountSorts() {
        Long low = doubanBook("Low", 3.0, 500).getId();
        Long high = doubanBook("High", 4.5, 20).getId();
        em.flush();
        assertThat(sortedIds("doubanRating", user.getId())).containsExactly(low, high);
        assertThat(sortedIds("-doubanRating", user.getId())).containsExactly(high, low);
        assertThat(sortedIds("doubanReviewCount", user.getId())).containsExactly(high, low);
        assertThat(sortedIds("-doubanReviewCount", user.getId())).containsExactly(low, high);
    }

    // ---- facets ----

    @Test
    void genreFacetMatchesAnyValue() {
        Long horror = book("H", null, null, Instant.now(), List.of("Horror"), List.of(), null).getId();
        Long romance = book("R", null, null, Instant.now(), List.of("Romance"), List.of(), null).getId();
        em.flush();
        assertThat(facetIds("genre", List.of("Horror"), user.getId())).containsExactlyInAnyOrder(horror);
        assertThat(facetIds("genre", List.of("Horror", "Romance"), user.getId())).containsExactlyInAnyOrder(horror, romance);
    }

    @Test
    void readStatusFacetIsPerUser() {
        BookEntity read = book("Read");
        BookEntity unread = book("Unread");
        progress(read, user, null, ReadStatus.READ, null, null);
        progress(unread, user, null, ReadStatus.UNREAD, null, null);
        em.flush();
        assertThat(facetIds("read_status", List.of("READ"), user.getId())).containsExactlyInAnyOrder(read.getId());
    }

    @Test
    void doubanRatingFacetMatchesRange() {
        Long mid = doubanBook("Mid", 3.5, null).getId();
        Long top = doubanBook("Top", 4.8, null).getId();
        book("Unrated");
        em.flush();
        assertThat(facetIds("douban_rating", List.of("3..<4"), user.getId())).containsExactlyInAnyOrder(mid);
        assertThat(facetIds("douban_rating", List.of("3..<4", "4.5..5"), user.getId())).containsExactlyInAnyOrder(mid, top);
    }

    @Test
    void doubanRatingFacetBandIncludesLowerBoundAndExcludesUpperBound() {
        Long lowerBound = doubanBook("Three", 3.0, null).getId();
        Long upperBound = doubanBook("Four", 4.0, null).getId();
        Long unrated = book("Unrated").getId();
        em.flush();
        assertThat(facetIds("douban_rating", List.of("3..<4"), user.getId())).containsExactlyInAnyOrder(lowerBound);
        assertThat(facetIds("douban_rating", List.of("4..<4.5"), user.getId())).containsExactlyInAnyOrder(upperBound);
        assertThat(facetIds("douban_rating", List.of(), user.getId())).containsExactlyInAnyOrder(lowerBound, upperBound, unrated);
    }

    private BookEntity doubanBook(String title, Double rating, Integer reviewCount) {
        BookEntity bookEntity = book(title);
        bookEntity.getMetadata().setDoubanRating(rating);
        bookEntity.getMetadata().setDoubanReviewCount(reviewCount);
        return bookEntity;
    }

    // ---- query ----

    @Test
    void queryMatchesTitleAuthorAndIsbn() {
        Long byTitle = book("The Hobbit", null, null, Instant.now(), List.of(), List.of(), null).getId();
        Long byAuthor = book("Unrelated", null, null, Instant.now(), List.of(), List.of("J.R.R. Tolkien"), null).getId();
        Long byIsbn = book("Another", null, null, Instant.now(), List.of(), List.of(), "9780261103344").getId();
        em.flush();

        assertThat(matchIds("hobbit")).containsExactlyInAnyOrder(byTitle);
        assertThat(matchIds("tolkien")).containsExactlyInAnyOrder(byAuthor);
        assertThat(matchIds("9780261103344")).containsExactlyInAnyOrder(byIsbn);
    }

    private Set<Long> matchIds(String query) {
        return bookRepository.findAll(BookSearchSpecification.matching(query)).stream()
                .map(BookEntity::getId).collect(Collectors.toSet());
    }
}
