package org.booklore.service.browse;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.booklore.BookloreApplication;
import org.booklore.browse.Link;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.Library;
import org.booklore.model.dto.browse.FacetGroupsResponse;
import org.booklore.model.dto.browse.FacetGroupsResponse.FacetGroup;
import org.booklore.model.dto.browse.FacetGroupsResponse.FacetLink;
import org.booklore.model.entity.AuthorEntity;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.CategoryEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.entity.ShelfEntity;
import org.booklore.model.entity.UserContentRestrictionEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.ContentRestrictionMode;
import org.booklore.model.enums.ContentRestrictionType;
import org.booklore.service.opds.MagicShelfBookService;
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
import org.springframework.data.domain.PageRequest;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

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
@Import(BookFacetsTest.TestConfig.class)
class BookFacetsTest {

    @Autowired
    private BrowseService<BookEntity, Book> bookBrowse;
    @Autowired
    private ObjectMapper springMapper;
    @MockitoBean
    private AuthenticationService authenticationService;
    @MockitoBean
    private MagicShelfBookService magicShelfBookService;

    @PersistenceContext
    private EntityManager em;

    private BookLoreUserEntity userEntity;
    private LibraryEntity library;
    private LibraryPathEntity libraryPath;
    private final Map<String, CategoryEntity> categories = new HashMap<>();
    private final Map<String, AuthorEntity> authors = new HashMap<>();

    @TestConfiguration
    public static class TestConfig {
        @Bean
        @Primary
        public TaskCronService taskCronService() {
            return mock(TaskCronService.class);
        }
    }

    @BeforeEach
    void seed() {
        bookBrowse.clearCache();
        userEntity = BookLoreUserEntity.builder().username("reader").passwordHash("x").name("Reader").build();
        em.persist(userEntity);
        library = LibraryEntity.builder().name("Lib").icon("book").watch(false)
                .formatPriority(List.of(BookFileType.EPUB)).build();
        em.persist(library);
        libraryPath = LibraryPathEntity.builder().library(library).path("/p").build();
        em.persist(libraryPath);
        when(authenticationService.getAuthenticatedUser()).thenReturn(nonAdminUser());
    }

    private BookLoreUser nonAdminUser() {
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();
        permissions.setAdmin(false);
        return BookLoreUser.builder()
                .id(userEntity.getId())
                .assignedLibraries(List.of(Library.builder().id(library.getId()).build()))
                .permissions(permissions)
                .build();
    }

    private BookMetadataEntity book(String title, String genre, String authorName) {
        BookEntity bookEntity = BookEntity.builder()
                .library(library).libraryPath(libraryPath).addedOn(Instant.now()).deleted(false).build();
        em.persist(bookEntity);
        BookMetadataEntity metadata = BookMetadataEntity.builder().book(bookEntity).title(title).build();
        metadata.setCategories(java.util.Set.of(category(genre)));
        metadata.setAuthors(List.of(author(authorName)));
        em.persist(metadata);
        bookEntity.setMetadata(metadata);
        return metadata;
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
            em.persist(e);
            return e;
        });
    }

    private FacetGroup group(FacetGroupsResponse response, String key) {
        return response.facets().stream()
                .filter(g -> g.metadata() != null && key.equals(g.metadata().key()))
                .findFirst().orElseThrow();
    }

    private FacetGroup facet(String key, List<String> selection) {
        return facet(key, selection, null);
    }

    private FacetGroup facet(String key, List<String> selection, String facetLogic) {
        return group(bookBrowse.getFacet(key, selection, facetLogic, null, null, PageRequest.of(0, 100)), key);
    }

    private Long count(FacetGroup group, String value) {
        Optional<FacetLink> link = group.links().stream().filter(l -> value.equals(l.value())).findFirst();
        return link.map(l -> l.properties().numberOfItems()).orElse(null);
    }

    private FacetLink link(FacetGroup group, String value) {
        return group.links().stream()
                .filter(l -> value.equals(l.value()))
                .findFirst().orElseThrow();
    }

    @Test
    void scalarValuesAndRatingBandsCountMatchingBooks() {
        BookMetadataEntity first = book("A", "Horror", "Alice");
        first.setLanguage("en");
        first.setGoodreadsRating(3.5);
        BookMetadataEntity second = book("B", "Romance", "Bob");
        second.setLanguage("en");
        second.setGoodreadsRating(4.5);
        BookMetadataEntity third = book("C", "Fantasy", "Cara");
        third.setLanguage("fr");
        third.setGoodreadsRating(3.5);
        em.flush();

        assertThat(count(facet("language", null), "en")).isEqualTo(2);
        assertThat(count(facet("language", null), "fr")).isEqualTo(1);
        FacetGroup ratings = facet("goodreads_rating", List.of("language:en"));
        assertThat(count(ratings, "3..<4")).isEqualTo(1);
        assertThat(count(ratings, "4.5..*")).isEqualTo(1);
    }

    @Test
    void repeatedAuthorCreditsAndFileTypesCountEachBookOnce() {
        BookMetadataEntity metadata = book("A", "Horror", "Alice");
        metadata.setAuthors(List.of(author("Alice"), author("Alice")));
        for (String name : List.of("first.epub", "second.epub")) {
            em.persist(BookFileEntity.builder().book(metadata.getBook())
                    .fileName(name).fileSubPath("").isBookFormat(true)
                    .bookType(BookFileType.EPUB).build());
        }
        em.flush();

        assertThat(count(facet("author", null), "Alice")).isEqualTo(1);
        assertThat(count(facet("file_type", null), "EPUB")).isEqualTo(1);
    }

    @Test
    void nestedCollectionFilterKeepsScalarAndBandCountsDistinct() {
        BookMetadataEntity first = book("A", "Horror", "Alice");
        first.setAuthors(List.of(author("Alice"), author("Bob")));
        first.setLanguage("en");
        first.setGoodreadsRating(3.5);
        BookMetadataEntity second = book("B", "Romance", "Alice");
        second.setLanguage("en");
        second.setGoodreadsRating(3.5);
        when(magicShelfBookService.toSpecification(userEntity.getId(), 99L))
                .thenReturn((root, query, cb) ->
                        cb.isNotNull(root.join("metadata").join("authors").get("id")));
        em.flush();

        List<String> selection = List.of("shelf:magic:99");
        assertThat(count(facet("language", selection), "en")).isEqualTo(2);
        assertThat(count(facet("goodreads_rating", selection), "3..<4")).isEqualTo(2);
    }

    @Test
    void shelfFacetCountsMagicShelvesWithinOtherSelections() {
        book("A", "Horror", "Alice");
        book("B", "Horror", "Bob");
        book("C", "Romance", "Cara");
        Map<Long, Specification<BookEntity>> rules = new LinkedHashMap<>();
        rules.put(7L, (root, query, cb) -> cb.equal(root.join("metadata").join("categories").get("name"), "Horror"));
        rules.put(8L, (root, query, cb) -> cb.equal(root.join("metadata").get("title"), "C"));
        rules.put(9L, (root, query, cb) -> cb.equal(root.join("metadata").get("title"), "missing"));
        when(magicShelfBookService.visibleShelfRules(userEntity.getId())).thenReturn(rules);
        em.flush();

        FacetGroup shelves = facet("shelf", null);
        assertThat(count(shelves, "magic:7")).isEqualTo(2);
        assertThat(count(shelves, "magic:8")).isEqualTo(1);
        assertThat(count(shelves, "magic:9")).isNull();
        assertThat(link(shelves, "magic:7").href()).isEqualTo("/api/v1/books/page?facet=shelf%3Amagic%3A7");

        FacetGroup romanceShelves = facet("shelf", List.of("genre:Romance"));
        assertThat(count(romanceShelves, "magic:7")).isNull();
        assertThat(count(romanceShelves, "magic:8")).isEqualTo(1);

        assertThat(group(bookBrowse.getFacets(null, null, null), "shelf").metadata().hasItems()).isTrue();
        assertThat(group(bookBrowse.getFacets(List.of("genre:Fantasy"), null, null), "shelf").metadata().hasItems()).isFalse();
    }

    @Test
    void shelfFacetsOnlyUseOwnAndPublicShelves() {
        BookLoreUserEntity other = BookLoreUserEntity.builder().username("other").passwordHash("x").name("Other").build();
        em.persist(other);
        ShelfEntity own = shelf(userEntity, false);
        ShelfEntity otherPrivate = shelf(other, false);
        ShelfEntity otherPublic = shelf(other, true);
        book("A", "Horror", "Alice").getBook().getShelves().add(own);
        book("B", "Horror", "Bob").getBook().getShelves().add(otherPrivate);
        book("C", "Horror", "Cara").getBook().getShelves().add(otherPublic);
        book("D", "Horror", "Dan");
        em.flush();

        FacetGroup shelves = facet("shelf", null);
        assertThat(count(shelves, String.valueOf(own.getId()))).isEqualTo(1);
        assertThat(count(shelves, String.valueOf(otherPublic.getId()))).isEqualTo(1);
        assertThat(count(shelves, String.valueOf(otherPrivate.getId()))).isNull();
        assertThat(count(facet("library", List.of("shelf:" + otherPrivate.getId())), String.valueOf(library.getId()))).isNull();

        FacetGroup status = facet("shelf_status", null);
        assertThat(count(status, "shelved")).isEqualTo(2);
        assertThat(count(status, "unshelved")).isEqualTo(2);
        assertThat(count(facet("library", List.of("shelf_status:unshelved")), String.valueOf(library.getId()))).isEqualTo(2);
    }

    @Test
    void shelfFacetReturnsEveryShelf() {
        BookMetadataEntity metadata = book("A", "Horror", "Alice");
        for (int i = 0; i < 101; i++) {
            metadata.getBook().getShelves().add(shelf(userEntity, false));
        }
        em.flush();

        assertThat(facet("shelf", null).links()).hasSize(101);
    }

    private ShelfEntity shelf(BookLoreUserEntity owner, boolean isPublic) {
        ShelfEntity shelf = ShelfEntity.builder().user(owner).name("Shelf " + UUID.randomUUID()).isPublic(isPublic).build();
        em.persist(shelf);
        return shelf;
    }

    @Test
    void countsDiscreteFacetsWithCounts() {
        book("A", "Horror", "Alice");
        book("B", "Romance", "Bob");
        em.flush();

        FacetGroup genre = facet("genre", null);

        assertThat(count(genre, "Horror")).isEqualTo(1);
        assertThat(count(genre, "Romance")).isEqualTo(1);
        assertThat(facet("author", null).links()).extracting(FacetLink::value).contains("Alice", "Bob");
    }

    @Test
    void selectedFacetIsOmittedFromItsOwnCounts() {
        book("A", "Horror", "Alice");
        book("B", "Horror", "Alice");
        book("C", "Romance", "Bob");
        em.flush();

        List<String> selection = List.of("genre:Horror");
        FacetGroup genre = facet("genre", selection);

        // genre omits itself: both Horror (2) and Romance (1) still appear with full counts.
        assertThat(count(genre, "Horror")).isEqualTo(2);
        assertThat(count(genre, "Romance")).isEqualTo(1);

        // a different facet honors the genre:Horror filter: only Horror authors remain.
        assertThat(facet("author", selection).links()).extracting(FacetLink::value).containsExactly("Alice");
    }

    @Test
    void valuesAreOrderedByCountDescending() {
        book("A", "Horror", "Alice");
        book("B", "Horror", "Alice");
        book("C", "Romance", "Bob");
        em.flush();

        List<String> genres = facet("genre", null).links().stream().map(FacetLink::value).toList();
        assertThat(genres).containsExactly("Horror", "Romance");
    }

    @Test
    void linksCarryAddHrefAndCount() {
        book("A", "Horror", "Alice");
        em.flush();

        FacetLink horror = link(facet("genre", null), "Horror");
        assertThat(horror.href()).isEqualTo("/api/v1/books/page?facet=genre%3AHorror");
        assertThat(horror.properties().numberOfItems()).isEqualTo(1);
        assertThat(horror.rel()).containsExactly("facet");
    }

    @Test
    void responseIsCachedPerParameters() {
        book("A", "Horror", "Alice");
        em.flush();
        FacetGroupsResponse first = bookBrowse.getFacets(null, null, null);
        FacetGroupsResponse second = bookBrowse.getFacets(null, null, null);
        assertThat(first).isSameAs(second);
    }

    @Test
    void includesSortGroup() {
        book("A", "Horror", "Alice");
        em.flush();
        FacetGroup sort = group(bookBrowse.getFacets(null, null, null), "sort");
        assertThat(sort.metadata().rel()).isEqualTo("sort");
        assertThat(sort.links()).extracting(FacetLink::value).contains("title", "-title");
        assertThat(sort.links()).allSatisfy(l -> assertThat(l.rel()).containsExactly("sort"));
    }

    @Test
    void emptyFacetListBehavesLikeNullFacet() {
        book("A", "Horror", "Alice");
        book("B", "Romance", "Bob");
        em.flush();

        FacetGroup withNull = facet("genre", null);
        FacetGroup withEmpty = facet("genre", List.of());

        assertThat(count(withEmpty, "Horror")).isEqualTo(count(withNull, "Horror"));
        assertThat(count(withEmpty, "Romance")).isEqualTo(count(withNull, "Romance"));
        assertThat(count(withEmpty, "Horror")).isEqualTo(1);
    }

    @Test
    void multipleSelectionsFilterAcrossFacets() {
        book("A", "Horror", "Alice");
        book("B", "Horror", "Bob");
        book("C", "Romance", "Alice");
        em.flush();

        List<String> selection = List.of("genre:Horror", "author:Alice");
        FacetGroup genre = facet("genre", selection);
        FacetGroup author = facet("author", selection);

        assertThat(count(genre, "Horror")).isEqualTo(1);
        assertThat(count(genre, "Romance")).isEqualTo(1);

        assertThat(count(author, "Alice")).isEqualTo(1);
        assertThat(count(author, "Bob")).isEqualTo(1);
    }

    @Test
    void facetLogicCombinesSelectedValues() {
        book("A", "Horror", "Alice");
        book("B", "Romance", "Bob");
        book("C", "Fantasy", "Cara");
        em.flush();

        List<String> genres = List.of("genre:Horror", "genre:Romance");

        assertThat(facet("author", genres, "or").links())
                .extracting(FacetLink::value).containsExactlyInAnyOrder("Alice", "Bob");

        assertThat(facet("author", genres, "and").links()).isEmpty();

        assertThat(facet("author", genres, "not").links())
                .extracting(FacetLink::value).containsExactly("Cara");
    }

    @Test
    void facetCountsApplyPrefixedValues() {
        book("A", "Horror", "Alice");
        book("B", "Romance", "Bob");
        book("C", "Fantasy", "Cara");
        em.flush();

        assertThat(facet("author", List.of("genre:Horror", "genre:Romance")).links())
                .extracting(FacetLink::value).containsExactlyInAnyOrder("Alice", "Bob");

        assertThat(facet("author", List.of("+genre:Horror", "+genre:Romance")).links()).isEmpty();

        assertThat(facet("author", List.of("-genre:Horror", "-genre:Romance")).links())
                .extracting(FacetLink::value).containsExactly("Cara");

        assertThat(count(facet("genre", List.of("-genre:Horror")), "Horror")).isNull();
    }

    @Test
    void truncatesValuesAtMax() {
        for (int i = 0; i < 101; i++) {
            book("T" + i, "Genre" + i, "Author" + i);
        }
        em.flush();

        for (String key : List.of("genre", "author")) {
            FacetGroupsResponse response = bookBrowse.getFacet(key, null, null, null, null, PageRequest.of(0, 200));
            assertThat(group(response, key).links()).hasSize(100);
        }
    }

    @Test
    void individualFacetPagesWithNextLink() {
        book("A", "Horror", "Alice");
        book("B", "Romance", "Alice");
        book("C", "Fantasy", "Bob");
        em.flush();

        List<String> selection = List.of("genre:Horror", "author:Alice");
        FacetGroupsResponse first = bookBrowse.getFacet("genre", selection, null, null, null, PageRequest.of(0, 1));
        FacetGroupsResponse last = bookBrowse.getFacet("genre", selection, null, null, null, PageRequest.of(1, 1));

        assertThat(group(first, "genre").links()).extracting(FacetLink::value).containsExactly("Horror");
        assertThat(group(first, "genre").links().getFirst().rel()).containsExactly("self", "facet");
        assertThat(first.links().getLast().href())
                .isEqualTo("/api/v1/books/facets/genre?facet=genre%3AHorror&facet=author%3AAlice&page=1&size=1");
        assertThat(group(last, "genre").links()).extracting(FacetLink::value).containsExactly("Romance");
        assertThat(last.links()).extracting(Link::rel).containsExactly(List.of("self"));
    }

    @Test
    void listsEveryFacetWithWhetherItHasItems() {
        book("A", "Horror", "Alice").setPageCount(120);
        book("B", "Horror", "Alice").getBook().setIsPhysical(true);
        em.flush();

        FacetGroupsResponse response = bookBrowse.getFacets(null, null, null);

        for (String key : List.of("genre", "page_count", "file_type")) {
            assertThat(group(response, key).metadata().hasItems()).isTrue();
        }
        for (String key : List.of("mood", "goodreads_rating")) {
            assertThat(group(response, key).metadata().hasItems()).isFalse();
        }
        assertThat(group(response, "sort").metadata().hasItems()).isNull();
        assertThat(group(response, "genre").links()).isEmpty();
        assertThat(springMapper.writeValueAsString(group(response, "mood").metadata()))
                .isEqualTo("{\"rel\":\"facet\",\"key\":\"mood\",\"title\":\"Moods\",\"hasItems\":false}");
    }

    @Test
    void numberFacetBoundsCoverValuesPastTheCap() {
        for (int i = 1; i <= 101; i++) {
            book("T" + i, "Genre", "Author").setPageCount(i);
        }
        em.flush();

        FacetGroup pageCount = facet("page_count", null);

        assertThat(pageCount.links()).hasSize(1);
        FacetLink range = pageCount.links().getFirst();
        assertThat(range.templated()).isTrue();
        assertThat(range.href()).isEqualTo("/api/v1/books/page?facet=page_count%3A{min}..{max}");
        assertThat(range.properties().min().intValue()).isEqualTo(1);
        assertThat(range.properties().max().intValue()).isEqualTo(101);
        assertThat(facet("genre", null).links()).noneMatch(l -> Boolean.TRUE.equals(l.templated()));
    }

    @Test
    void ratingFacetCountsBandsAcrossEveryValue() {
        for (int i = 0; i < 150; i++) {
            book("R" + i, "Genre", "Author").setGoodreadsRating(3.5 + i / 1000.0);
        }
        book("Four", "Genre", "Author").setGoodreadsRating(4.0);
        book("Edge", "Genre", "Author").setGoodreadsRating(4.5);
        book("High", "Genre", "Author").setGoodreadsRating(4.8);
        em.flush();

        FacetGroup goodreads = facet("goodreads_rating", List.of("goodreads_rating:4..<4.5"));

        FacetLink range = goodreads.links().getFirst();
        assertThat(range.templated()).isTrue();
        assertThat(range.href()).isEqualTo("/api/v1/books/page?facet=goodreads_rating%3A4..%3C4.5&facet=goodreads_rating%3A{min}..{max}");
        assertThat(range.properties().min().doubleValue()).isEqualTo(3.5);
        assertThat(range.properties().max().doubleValue()).isEqualTo(4.8);
        assertThat(goodreads.links()).filteredOn(l -> l.templated() == null).extracting(FacetLink::value)
                .containsExactly("0..<1", "1..<2", "2..<3", "3..<4", "4..<4.5", "4.5..*");
        assertThat(count(goodreads, "0..<1")).isZero();
        assertThat(count(goodreads, "3..<4")).isEqualTo(150);
        assertThat(count(goodreads, "4..<4.5")).isEqualTo(1);
        assertThat(count(goodreads, "4.5..*")).isEqualTo(2);
        assertThat(link(goodreads, "4..<4.5").rel()).containsExactly("self", "facet");
    }

    @Test
    void individualFacetSearchesValuesPastTheTopHundred() {
        for (int i = 0; i < 120; i++) {
            book("T" + i, "Genre" + i, "Author");
        }
        book("Rare", "Zebra Fiction", "Author");
        em.flush();

        FacetGroupsResponse response = bookBrowse.getFacet("genre", null, null, null, "zebra", PageRequest.of(0, 20));

        assertThat(group(response, "genre").links()).extracting(FacetLink::value).containsExactly("Zebra Fiction");
        assertThat(response.links().getFirst().href()).isEqualTo("/api/v1/books/facets/genre?search=zebra&page=0&size=20");
    }

    @Test
    void individualFacetSearchMatchesWildcardCharactersLiterally() {
        book("A", "Sci_Fi", "Author");
        book("B", "100% Horror", "Author");
        book("C", "Wow!", "Author");
        book("D", "Romance", "Author");
        em.flush();

        for (String term : List.of("_", "%", "!")) {
            FacetGroupsResponse response = bookBrowse.getFacet("genre", null, null, null, term, PageRequest.of(0, 20));
            assertThat(group(response, "genre").links()).extracting(FacetLink::value).containsExactly(
                    switch (term) {
                        case "_" -> "Sci_Fi";
                        case "%" -> "100% Horror";
                        default -> "Wow!";
                    });
        }
    }

    @Test
    void allValuesReturnsEveryMatchingValuePastTheCap() {
        for (int i = 0; i < 120; i++) {
            book("T" + i, "Zebra " + i, "Author");
        }
        book("Other", "Horse", "Author");
        em.flush();

        assertThat(bookBrowse.allValues("genre", "zebra"))
                .hasSize(120)
                .allMatch(value -> value.startsWith("Zebra "));
    }

    @Test
    void individualFacetSearchIsLimitedToNameFacets() {
        assertThatThrownBy(() -> bookBrowse.getFacet("page_count", null, null, null, "12", PageRequest.of(0, 20)))
                .hasMessage("Facet cannot be searched: page_count");
    }

    @Test
    void activeFacetIsMarkedSelfWithCurrentPageHref() {
        book("A", "Horror", "Alice");
        book("B", "Romance", "Bob");
        em.flush();

        FacetGroup genre = facet("genre", List.of("genre:Horror"));
        FacetLink horror = link(genre, "Horror");
        FacetLink romance = link(genre, "Romance");

        assertThat(horror.rel()).containsExactly("self", "facet");
        assertThat(horror.href()).isEqualTo("/api/v1/books/page?facet=genre%3AHorror");

        assertThat(romance.rel()).containsExactly("facet");
        assertThat(romance.href()).isEqualTo("/api/v1/books/page?facet=genre%3AHorror&facet=genre%3ARomance");
    }

    @Test
    void activeFacetSelfHrefKeepsAllSelections() {
        book("A", "Horror", "Alice");
        em.flush();

        FacetGroup genre = facet("genre", List.of("genre:Horror", "author:Alice"));
        FacetLink horror = link(genre, "Horror");

        assertThat(horror.rel()).containsExactly("self", "facet");
        assertThat(horror.href()).isEqualTo("/api/v1/books/page?facet=genre%3AHorror&facet=author%3AAlice");
    }

    @Test
    void activeFacetMatchIsCaseInsensitive() {
        book("A", "Horror", "Alice");
        em.flush();

        FacetGroup genre = facet("genre", List.of("genre:horror"));
        FacetLink horror = link(genre, "Horror");

        assertThat(horror.rel()).contains("self");
    }

    @Test
    void responseCarriesTopLevelSelfLink() {
        book("A", "Horror", "Alice");
        em.flush();

        Link bare = bookBrowse.getFacets(null, null, null).links().getFirst();
        assertThat(bare.rel()).containsExactly("self");
        assertThat(bare.href()).isEqualTo("/api/v1/books/facets");
        assertThat(bare.type()).isEqualTo(Link.JSON_TYPE);

        Link filtered = bookBrowse.getFacets(List.of("genre:Horror"), null, "dune").links().getFirst();
        assertThat(filtered.rel()).containsExactly("self");
        assertThat(filtered.href()).isEqualTo("/api/v1/books/facets?facet=genre%3AHorror&query=dune");
    }

    // Serializes through the Spring-managed Jackson 3 mapper, the same one the HTTP
    // layer uses, so a mapper/annotation mismatch can't slip through unit tests again.
    @Test
    void springMapperSerializesSingleRelAsString() {
        book("A", "Horror", "Alice");
        em.flush();

        String json = springMapper.writeValueAsString(
                bookBrowse.getFacet("genre", List.of("genre:Horror"), null, null, null, PageRequest.of(0, 100)));

        assertThat(json).contains("\"rel\":\"self\"");
        assertThat(json).contains("\"rel\":[\"self\",\"facet\"]");
        assertThat(json).doesNotContain("\"rel\":[\"self\"]");
        assertThat(json).doesNotContain("\"rel\":[\"facet\"]");
    }

    @Test
    void nonAdminWithNoLibrariesGetsNoFacetValues() {
        book("A", "Horror", "Alice");
        em.flush();
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();
        permissions.setAdmin(false);
        when(authenticationService.getAuthenticatedUser()).thenReturn(BookLoreUser.builder()
                .id(userEntity.getId())
                .assignedLibraries(List.of())
                .permissions(permissions)
                .build());

        assertThat(facet("genre", null).links()).isEmpty();
        assertThat(facet("author", null).links()).isEmpty();
    }

    @Test
    void contentRestrictionsExcludeBooksFromCounts() {
        em.persist(UserContentRestrictionEntity.builder()
                .user(userEntity)
                .restrictionType(ContentRestrictionType.CATEGORY)
                .mode(ContentRestrictionMode.EXCLUDE)
                .value("Horror")
                .build());
        book("H", "Horror", "Alice");
        book("R", "Romance", "Bob");
        em.flush();

        assertThat(count(facet("genre", null), "Romance")).isEqualTo(1);
        assertThat(count(facet("genre", null), "Horror")).isNull();
        assertThat(count(facet("author", null), "Alice")).isNull();
    }

    @Test
    void publishedYearFacetExtractsAndFiltersByYear() {
        book("Old", "Horror", "Alice").setPublishedDate(LocalDate.of(1999, 12, 31));
        book("New", "Romance", "Bob").setPublishedDate(LocalDate.of(2024, 6, 15));
        em.flush();

        FacetGroup years = facet("published_year", null);
        assertThat(years.links()).hasSize(1);
        assertThat(years.links().getFirst().properties().min().intValue()).isEqualTo(1999);
        assertThat(years.links().getFirst().properties().max().intValue()).isEqualTo(2024);

        assertThat(count(facet("genre", List.of("published_year:2024")), "Romance")).isEqualTo(1);
        assertThat(count(facet("genre", List.of("published_year:2024")), "Horror")).isNull();
    }

    @Test
    void seriesFacetGroupsAndFiltersByNormalizedName() {
        book("A", "Horror", "Alice").setSeriesName("Die Straße");
        book("B", "Romance", "Alice").setSeriesName("die strasse");
        book("C", "Crime", "Alice").setSeriesName("Її");
        book("D", "Poetry", "Alice").setSeriesName("Іі");
        Long blankSeriesBook = book("E", "Essay", "Alice").getBook().getId();
        em.flush();
        em.createNativeQuery("UPDATE book_metadata SET series_name = ' ' WHERE book_id = ?")
                .setParameter(1, blankSeriesBook).executeUpdate();

        FacetGroup series = facet("series", null);

        assertThat(series.links()).extracting(link -> link.properties().numberOfItems()).containsExactly(2L, 1L, 1L);
        assertThat(series.links().getFirst().value()).isIn("Die Straße", "die strasse");
        assertThat(count(series, "Її")).isEqualTo(1);
        assertThat(count(series, "Іі")).isEqualTo(1);
        assertThat(facet("genre", List.of("series:DIE STRASSE")).links()).extracting(FacetLink::value)
                .containsExactlyInAnyOrder("Horror", "Romance");
        assertThat(facet("genre", List.of("series:Її")).links()).extracting(FacetLink::value).containsExactly("Crime");
    }

    @Test
    void genreFacetGroupsByNormalizedName() {
        book("A", "Її", "Alice");
        book("B", "Іі", "Alice");
        em.flush();

        FacetGroup genre = facet("genre", null);

        assertThat(count(genre, "Її")).isEqualTo(1);
        assertThat(count(genre, "Іі")).isEqualTo(1);
    }
}
