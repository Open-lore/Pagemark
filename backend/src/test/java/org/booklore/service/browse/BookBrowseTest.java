package org.booklore.service.browse;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.booklore.BookloreApplication;
import org.booklore.browse.BrowsePage;
import org.booklore.browse.CursorCodec;
import org.booklore.browse.Link;
import org.booklore.exception.APIException;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.Library;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.CategoryEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.entity.UserContentRestrictionEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.ContentRestrictionMode;
import org.booklore.model.enums.ContentRestrictionType;
import org.booklore.repository.BookRepository;
import org.booklore.service.task.TaskCronService;
import org.booklore.test.DatabaseTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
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
@Import(BookBrowseTest.TestConfig.class)
class BookBrowseTest {

    @Autowired
    private BrowseService<BookEntity, Book> bookBrowse;
    @Autowired
    private BookRepository bookRepository;
    @Autowired
    private BookSeriesCollapsePageFetcher bookSeriesCollapsePageFetcher;
    @MockitoBean
    private AuthenticationService authenticationService;

    @PersistenceContext
    private EntityManager em;

    private BookLoreUserEntity userEntity;
    private LibraryEntity library;
    private LibraryPathEntity libraryPath;
    private final Map<String, CategoryEntity> categories = new HashMap<>();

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

    private BookEntity book(String title, List<String> categoryNames) {
        BookEntity bookEntity = BookEntity.builder()
                .library(library).libraryPath(libraryPath).addedOn(Instant.now()).deleted(false).build();
        em.persist(bookEntity);
        BookMetadataEntity metadata = BookMetadataEntity.builder().book(bookEntity).title(title).build();
        metadata.setCategories(categoryNames.stream().map(this::category).collect(Collectors.toSet()));
        em.persist(metadata);
        bookEntity.setMetadata(metadata);
        return bookEntity;
    }

    private CategoryEntity category(String name) {
        return categories.computeIfAbsent(name, n -> {
            CategoryEntity e = CategoryEntity.builder().name(n).build();
            em.persist(e);
            return e;
        });
    }

    private BrowsePage<Book> browse(String sort, List<String> facet, String query, String cursor, int page, int size) {
        return bookBrowse.browse(sort, facet, null, query, cursor, PageRequest.of(page, size));
    }

    private BrowsePage<Book> browseCollapsed(String sort, List<String> facet, String cursor, int size) {
        return bookBrowse.browse(sort, facet, null, null, cursor, PageRequest.of(0, size), bookSeriesCollapsePageFetcher, "collapse_series=true");
    }

    private BookEntity seriesBook(String title, String series, float number) {
        BookEntity bookEntity = book(title, List.of());
        bookEntity.getMetadata().setSeriesName(series);
        bookEntity.getMetadata().setSeriesNumber(number);
        return bookEntity;
    }

    private String nextCursor(BrowsePage<Book> page) {
        Link next = page.links().stream().filter(l -> l.rel().contains("next")).findFirst().orElseThrow();
        return next.href().substring(next.href().indexOf("cursor=") + "cursor=".length());
    }

    @Test
    void returnsPageWithTotalsAndCursorAndLinks() {
        book("Alpha", List.of());
        book("Bravo", List.of());
        em.flush();

        BrowsePage<Book> result = browse(null, null, null, null, 0, 20);

        assertThat(result.content()).hasSize(2);
        assertThat(result.page().totalElements()).isEqualTo(2);
        assertThat(result.page().cursor()).isNotBlank();
        assertThat(result.links().stream().anyMatch(l -> l.rel().contains("self"))).isTrue();
    }

    @Test
    void sortIsApplied() {
        Long b = book("Bravo", List.of()).getId();
        Long a = book("Alpha", List.of()).getId();
        em.flush();
        assertThat(browse("title", null, null, null, 0, 20).content().stream().map(Book::getId)).containsExactly(a, b);
        assertThat(browse("-title", null, null, null, 0, 20).content().stream().map(Book::getId)).containsExactly(b, a);
    }

    @Test
    void facetIsApplied() {
        Long horror = book("H", List.of("Horror")).getId();
        book("R", List.of("Romance"));
        em.flush();
        BrowsePage<Book> result = browse(null, List.of("genre:Horror"), null, null, 0, 20);
        assertThat(result.content().stream().map(Book::getId)).containsExactly(horror);
        assertThat(result.page().totalElements()).isEqualTo(1);
    }

    @Test
    void queryIsApplied() {
        Long hobbit = book("The Hobbit", List.of()).getId();
        book("Dune", List.of());
        em.flush();
        assertThat(browse(null, null, "hobbit", null, 0, 20).content().stream().map(Book::getId)).containsExactly(hobbit);
    }

    @Test
    void cursorWalkIsConsistent() {
        for (int i = 0; i < 5; i++) {
            book(String.format("Book%02d", i), List.of());
        }
        em.flush();

        BrowsePage<Book> page0 = browse("title", null, null, null, 0, 2);
        assertThat(page0.content()).hasSize(2);
        assertThat(page0.page().totalElements()).isEqualTo(5);

        BrowsePage<Book> page1 = browse("title", null, null, nextCursor(page0), 0, 2);
        assertThat(page1.content()).hasSize(2);
        assertThat(page1.content().stream().map(Book::getId))
                .doesNotContainAnyElementsOf(page0.content().stream().map(Book::getId).toList());
    }

    @Test
    void generatesRandomSeedForCursor() {
        var page = browse("random", null, null, null, 0, 2);
        String cursor = page.page().cursor();

        var codec = new CursorCodec();
        var values = codec.decode(cursor);

        assertThat(values.randomSeed()).isNotNull();
    }

    @Test
    void cursorWithConflictingFacetsIsRejected() {
        book("Alpha", List.of("Horror"));
        em.flush();
        String cursor = browse(null, null, null, null, 0, 20).page().cursor();
        assertThatThrownBy(() -> browse(null, List.of("genre:Horror"), null, cursor, 0, 20))
                .isInstanceOfSatisfying(APIException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST))
                .hasMessageContaining("does not match");
    }

    @Test
    void randomSortIsSameWithSameCursor() {
        for (int i = 0; i < 5; i++) {
            book(String.format("Book%02d", i), List.of());
        }
        em.flush();

        var response = browse("random", null, null, null, 0, 20);

        var ids = response.content().stream().map(Book::getId).toList();

        assertThat(browse("random", null, null, response.page().cursor(), 0, 20)
                .content().stream().map(Book::getId).toList()).isEqualTo(ids);

        assertThat(browse("random", null, null, response.page().cursor(), 0, 20)
                .content().stream().map(Book::getId).toList()).isEqualTo(ids);
    }

    @Test
    void deferredSortKeyIsRejected() {
        book("Alpha", List.of());
        em.flush();
        assertThatThrownBy(() -> browse("fileSizeKb", null, null, null, 0, 20))
                .isInstanceOfSatisfying(APIException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST))
                .hasMessageContaining("Unknown sort key");
    }

    @Test
    void findAllIdsMatchesPageOrderingForSameFilters() {
        for (int i = 0; i < 5; i++) {
            book(String.format("Book%02d", i), List.of());
        }
        em.flush();

        List<Long> pageIds = browse("title", null, null, null, 0, 20).content().stream().map(Book::getId).toList();
        List<Long> allIds = bookBrowse.findAllIds("title", null, null, null);

        assertThat(allIds).isEqualTo(pageIds);
    }

    @Test
    void findAllIdsAppliesFacets() {
        Long horror = book("H", List.of("Horror")).getId();
        book("R", List.of("Romance"));
        em.flush();
        assertThat(bookBrowse.findAllIds(null, List.of("genre:Horror"), null, null)).containsExactly(horror);
    }

    @Test
    void facetPrefixesRequireOrExcludeValues() {
        Long horror = book("H", List.of("Horror")).getId();
        Long both = book("HR", List.of("Horror", "Romance")).getId();
        BookEntity series = book("S", List.of());
        series.getMetadata().setSeriesName("Discworld");
        Long none = book("None", List.of()).getId();
        em.flush();
        assertThat(bookBrowse.findAllIds(null, List.of("+genre:Horror", "+genre:Romance"), null, null)).containsExactly(both);
        assertThat(bookBrowse.findAllIds(null, List.of("-genre:Romance", "-series:Discworld"), null, null))
                .containsExactlyInAnyOrder(horror, none);
    }

    @Test
    void facetLogicOnlyCombinesUnprefixedValues() {
        Long horror = book("H", List.of("Horror")).getId();
        Long romance = book("R", List.of("Romance")).getId();
        Long both = book("HR", List.of("Horror", "Romance")).getId();
        Long fantasy = book("HRF", List.of("Horror", "Romance", "Fantasy")).getId();
        em.flush();
        List<String> genres = List.of("genre:Horror", "genre:Romance");
        assertThat(bookBrowse.findAllIds(null, genres, null, null)).containsExactlyInAnyOrder(horror, romance, both, fantasy);
        assertThat(bookBrowse.findAllIds(null, genres, "and", null)).containsExactlyInAnyOrder(both, fantasy);
        assertThat(bookBrowse.findAllIds(null, List.of("genre:Horror", "genre:Romance", "-genre:Fantasy"), "and", null))
                .containsExactly(both);
    }

    @Test
    void findAllIdsRespectsLibraryScoping() {
        Long inLibrary = book("InLibrary", List.of()).getId();
        LibraryEntity otherLibrary = LibraryEntity.builder().name("Other").icon("book").watch(false)
                .formatPriority(List.of(BookFileType.EPUB)).build();
        em.persist(otherLibrary);
        LibraryPathEntity otherPath = LibraryPathEntity.builder().library(otherLibrary).path("/o").build();
        em.persist(otherPath);
        BookEntity outside = BookEntity.builder()
                .library(otherLibrary).libraryPath(otherPath).addedOn(Instant.now()).deleted(false).build();
        em.persist(outside);
        em.persist(BookMetadataEntity.builder().book(outside).title("Outside").build());
        em.flush();

        assertThat(bookBrowse.findAllIds(null, null, null, null)).containsExactly(inLibrary);
    }

    @Test
    void findByIdsReturnsBooksInRequestedOrder() {
        Long a = book("A", List.of()).getId();
        Long b = book("B", List.of()).getId();
        Long c = book("C", List.of()).getId();
        em.flush();

        assertThat(bookBrowse.findByIds(List.of(c, a, -1L, b, c)).stream().map(Book::getId)).containsExactly(c, a, b);
    }

    @Test
    void findByIdsRespectsLibraryScoping() {
        Long inLibrary = book("InLibrary", List.of()).getId();
        LibraryEntity otherLibrary = LibraryEntity.builder().name("Other").icon("book").watch(false)
                .formatPriority(List.of(BookFileType.EPUB)).build();
        em.persist(otherLibrary);
        LibraryPathEntity otherPath = LibraryPathEntity.builder().library(otherLibrary).path("/o").build();
        em.persist(otherPath);
        BookEntity outside = BookEntity.builder()
                .library(otherLibrary).libraryPath(otherPath).addedOn(Instant.now()).deleted(false).build();
        em.persist(outside);
        em.persist(BookMetadataEntity.builder().book(outside).title("Outside").build());
        em.flush();

        assertThat(bookBrowse.findByIds(List.of(outside.getId(), inLibrary)).stream().map(Book::getId)).containsExactly(inLibrary);
    }

    @Test
    void wrapLegacyAddsCursorAndLinksToExistingPage() {
        Book book = Book.builder().id(1L).build();
        org.springframework.data.domain.Page<Book> page =
                new org.springframework.data.domain.PageImpl<>(List.of(book), PageRequest.of(0, 20), 1);

        BrowsePage<Book> wrapped = bookBrowse.wrapLegacy(page, PageRequest.of(0, 20));

        assertThat(wrapped.content()).hasSize(1);
        assertThat(wrapped.page().totalElements()).isEqualTo(1);
        assertThat(wrapped.page().cursor()).isNotBlank();
        assertThat(wrapped.links().stream().anyMatch(l -> l.rel().contains("self"))).isTrue();
    }

    @Test
    void nonAdminSeesOnlyAssignedLibraries() {
        book("InLibrary", List.of());
        LibraryEntity otherLibrary = LibraryEntity.builder().name("Other").icon("book").watch(false)
                .formatPriority(List.of(BookFileType.EPUB)).build();
        em.persist(otherLibrary);
        LibraryPathEntity otherPath = LibraryPathEntity.builder().library(otherLibrary).path("/o").build();
        em.persist(otherPath);
        BookEntity outside = BookEntity.builder()
                .library(otherLibrary).libraryPath(otherPath).addedOn(Instant.now()).deleted(false).build();
        em.persist(outside);
        BookMetadataEntity md = BookMetadataEntity.builder().book(outside).title("Outside").build();
        em.persist(md);
        em.flush();

        BrowsePage<Book> result = browse(null, null, null, null, 0, 20);
        assertThat(result.content()).hasSize(1);
        assertThat(result.content().get(0).getId()).isNotEqualTo(outside.getId());
    }

    @Test
    void nonAdminWithNoLibrariesSeesNothing() {
        book("Alpha", List.of());
        em.flush();
        when(authenticationService.getAuthenticatedUser()).thenReturn(noLibrariesUser());

        BrowsePage<Book> result = browse(null, null, null, null, 0, 20);
        assertThat(result.content()).isEmpty();
        assertThat(result.page().totalElements()).isZero();
        assertThat(bookBrowse.findAllIds(null, null, null, null)).isEmpty();
    }

    @Test
    void contentRestrictionsExcludeBooks() {
        em.persist(UserContentRestrictionEntity.builder()
                .user(userEntity)
                .restrictionType(ContentRestrictionType.CATEGORY)
                .mode(ContentRestrictionMode.EXCLUDE)
                .value("Horror")
                .build());
        Long romance = book("R", List.of("Romance")).getId();
        book("H", List.of("Horror"));
        em.flush();

        assertThat(browse(null, null, null, null, 0, 20).content().stream().map(Book::getId))
                .containsExactly(romance);
        assertThat(bookBrowse.findAllIds(null, null, null, null)).containsExactly(romance);
    }

    @Test
    void collapsedSeriesPagesByGroupAndCountsMembers() {
        Long alpha = book("Alpha", List.of()).getId();
        Long second = seriesBook("Second", "Discworld", 2).getId();
        Long first = seriesBook("First", "Discworld", 1).getId();
        Long solo = seriesBook("Only", "Solo", 1).getId();
        Long zeta = book("Zeta", List.of()).getId();
        em.flush();

        BrowsePage<Book> page0 = browseCollapsed("title", null, null, 3);
        assertThat(page0.content().stream().map(Book::getId)).containsExactly(alpha, first, solo);
        assertThat(page0.content().get(0).getSeriesBookIds()).isNull();
        assertThat(page0.content().get(1).getSeriesBookIds()).containsExactly(second, first);
        assertThat(page0.content().get(2).getSeriesBookIds()).containsExactly(solo);
        assertThat(page0.page().totalElements()).isEqualTo(4);
        assertThat(page0.page().totalMembers()).isEqualTo(5);

        BrowsePage<Book> page1 = browseCollapsed(null, null, nextCursor(page0), 3);
        assertThat(page1.content().stream().map(Book::getId)).containsExactly(zeta);
        assertThatThrownBy(() -> browse(null, null, null, page0.page().cursor(), 0, 3))
                .isInstanceOfSatisfying(APIException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void collapsedSeriesGroupsSpellingsOfTheSameName() {
        Long first = seriesBook("First", "Die Straße", 1).getId();
        Long second = seriesBook("Second", "die strasse", 2).getId();
        Long yi = seriesBook("Yi", "Її", 1).getId();
        Long i = seriesBook("I", "Іі", 1).getId();
        em.flush();

        BrowsePage<Book> page = browseCollapsed("title", null, null, 20);

        assertThat(page.content()).extracting(Book::getSeriesBookIds)
                .containsExactlyInAnyOrder(List.of(first, second), List.of(yi), List.of(i));
        assertThat(page.page().totalElements()).isEqualTo(3);
        assertThat(page.page().totalMembers()).isEqualTo(4);
    }

    @Test
    void collapsedSeriesSortsByBestMatchingBook() {
        Instant now = Instant.now();
        BookEntity first = seriesBook("First", "Saga", 1);
        first.setAddedOn(now.minusSeconds(200));
        BookEntity latest = seriesBook("Second", "Saga", 2);
        latest.setAddedOn(now);
        BookEntity mid = book("Mid", List.of());
        mid.setAddedOn(now.minusSeconds(100));
        em.flush();

        assertThat(browseCollapsed("-addedOn", null, null, 20).content().stream().map(Book::getId))
                .containsExactly(first.getId(), mid.getId());
    }

    @Test
    void collapsedSeriesFiltersMembersByActiveFacet() {
        BookEntity excluded = book("First", List.of("Horror"));
        excluded.getMetadata().setSeriesName("Discworld");
        excluded.getMetadata().setSeriesNumber(1f);
        BookEntity included = book("Second", List.of("Fantasy"));
        included.getMetadata().setSeriesName("Discworld");
        included.getMetadata().setSeriesNumber(2f);
        em.flush();

        BrowsePage<Book> page = browseCollapsed("title", List.of("genre:Fantasy"), null, 20);
        assertThat(page.content().stream().map(Book::getId)).containsExactly(included.getId());
        assertThat(page.content().getFirst().getSeriesBookIds()).containsExactly(included.getId());
        assertThat(page.page().totalElements()).isEqualTo(1);
        assertThat(page.page().totalMembers()).isEqualTo(1);
    }

    @Test
    void collapsedSeriesRandomSortIsSameWithSameCursor() {
        seriesBook("First", "Saga", 1);
        seriesBook("Second", "Saga", 2);
        book("Standalone A", List.of());
        book("Standalone B", List.of());
        em.flush();

        BrowsePage<Book> response = browseCollapsed("random", null, null, 20);
        List<Long> ids = response.content().stream().map(Book::getId).toList();

        assertThat(ids).hasSize(3);
        assertThat(browseCollapsed("random", null, response.page().cursor(), 20)
                .content().stream().map(Book::getId).toList()).isEqualTo(ids);
    }

    private BookLoreUser noLibrariesUser() {
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();
        permissions.setAdmin(false);
        return BookLoreUser.builder()
                .id(userEntity.getId())
                .assignedLibraries(List.of())
                .permissions(permissions)
                .build();
    }
}
