package org.booklore.repository;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.booklore.BookloreApplication;
import org.booklore.model.entity.AuthorEntity;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.service.task.TaskCronService;
import org.booklore.test.DatabaseTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import org.springframework.boot.test.context.TestConfiguration;



@DatabaseTest
@SpringBootTest(classes = {
        BookloreApplication.class
})
@Transactional
@TestPropertySource(properties = {
        "app.path-config=build/tmp/test-config",
        "app.bookdrop-folder=build/tmp/test-bookdrop",
        "spring.main.allow-bean-definition-overriding=true",
        "spring.task.scheduling.enabled=false",
        "app.task.scan-library-cron=*/1 * * * * *",
        "app.task.process-bookdrop-cron=*/1 * * * * *",
        "app.features.oidc-enabled=false",
        "spring.jpa.properties.hibernate.connection.provider_disables_autocommit=false"
})
@Import(BookOpdsRepositoryDataJpaTest.TestConfig.class)
class BookOpdsRepositoryDataJpaTest {

    @Autowired
    private BookOpdsRepository bookOpdsRepository;

    @PersistenceContext
    private EntityManager entityManager;

    @TestConfiguration
    public static class TestConfig {
        @Bean
        @Primary
        public TaskCronService taskCronService() {
            return mock(TaskCronService.class);
        }
    }

    @Test
    void contextLoads() {
        assertThat(bookOpdsRepository).isNotNull();
    }

    @Test
    void findAllWithMetadataByIds_executesAgainstJpaMetamodel() {
        LibraryEntity library = LibraryEntity.builder()
                .name("Test Library")
                .icon("book")
                .watch(false)
                .build();
        entityManager.persist(library);
        entityManager.flush();

        LibraryPathEntity libraryPath = LibraryPathEntity.builder()
                .library(library)
                .path("/test/path")
                .build();
        entityManager.persist(libraryPath);
        entityManager.flush();

        BookEntity book = BookEntity.builder()
                .library(library)
                .libraryPath(libraryPath)
                .addedOn(Instant.now())
                .deleted(false)
                .build();
        entityManager.persist(book);
        entityManager.flush();

        BookMetadataEntity metadata = BookMetadataEntity.builder()
                .book(book)
                .bookId(book.getId())
                .title("Test Title")
                .build();
        entityManager.persist(metadata);
        entityManager.flush();

        List<BookEntity> result = bookOpdsRepository.findAllWithMetadataByIds(List.of(book.getId()));
        assertThat(result).hasSize(1);
        assertThat(result.get(0).getId()).isEqualTo(book.getId());
    }

    @Test
    void seriesAndAuthorsAreListedOnceAndFoundWhateverTheirSpelling() {
        LibraryEntity library = LibraryEntity.builder().name("Library").icon("book").watch(false).build();
        entityManager.persist(library);
        LibraryPathEntity path = LibraryPathEntity.builder().library(library).path("/books").build();
        entityManager.persist(path);
        AuthorEntity nesbo = AuthorEntity.builder().name("Jo Nesbø").build();
        entityManager.persist(nesbo);
        Long first = seriesBook(library, path, "Die Straße", nesbo);
        Long second = seriesBook(library, path, "die strasse", nesbo);
        entityManager.flush();
        PageRequest page = PageRequest.of(0, 10);

        Page<String> series = bookOpdsRepository.findDistinctSeries(page);
        assertThat(series.getContent()).singleElement().isIn("Die Straße", "die strasse");
        assertThat(series.getTotalElements()).isEqualTo(1);
        assertThat(bookOpdsRepository.findDistinctSeriesByLibraryIds(List.of(library.getId()), page).getContent())
                .singleElement().isIn("Die Straße", "die strasse");
        assertThat(bookOpdsRepository.findDistinctSeriesByLibraryIds(List.of(-1L), page).getContent()).isEmpty();
        assertThat(bookOpdsRepository.findBookIdsByNormalizedSeriesName("die strasse", page).getContent()).containsExactlyInAnyOrder(first, second);
        assertThat(bookOpdsRepository.findDistinctAuthorNames(page).getContent()).containsExactly("Jo Nesbø");
        assertThat(bookOpdsRepository.findBookIdsByNormalizedAuthorName("jo nesbo", page).getContent()).containsExactlyInAnyOrder(first, second);
    }

    private Long seriesBook(LibraryEntity library, LibraryPathEntity path, String series, AuthorEntity author) {
        BookEntity book = BookEntity.builder().library(library).libraryPath(path).addedOn(Instant.now()).deleted(false).build();
        entityManager.persist(book);
        entityManager.persist(BookMetadataEntity.builder().book(book).bookId(book.getId()).title(series)
                .seriesName(series).authors(new ArrayList<>(List.of(author))).build());
        return book.getId();
    }
}
