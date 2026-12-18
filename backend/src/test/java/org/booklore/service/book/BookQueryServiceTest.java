package org.booklore.service.book;

import org.booklore.mapper.v2.BookMapperV2;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.Shelf;
import org.booklore.model.entity.BookEntity;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class BookQueryServiceTest {

    @Test
    void mapEntitiesToDto_keepsPublicShelvesForUser() {
        BookMapperV2 bookMapperV2 = mock(BookMapperV2.class);
        BookQueryService bookQueryService = new BookQueryService(null, bookMapperV2, null, null);
        BookEntity bookEntity = BookEntity.builder().id(1L).build();
        Shelf ownShelf = Shelf.builder().id(1L).userId(1L).publicShelf(false).build();
        Shelf otherPrivateShelf = Shelf.builder().id(2L).userId(2L).publicShelf(false).build();
        Shelf otherPublicShelf = Shelf.builder().id(3L).userId(2L).publicShelf(true).build();
        when(bookMapperV2.toDTO(bookEntity)).thenReturn(Book.builder()
                .shelves(Set.of(ownShelf, otherPrivateShelf, otherPublicShelf))
                .build());

        List<Book> result = bookQueryService.mapEntitiesToDto(List.of(bookEntity), true, 1L);

        assertThat(result.getFirst().getShelves())
                .containsExactlyInAnyOrder(ownShelf, otherPublicShelf);
    }

    @Test
    void mapEntitiesToDto_keepsProviderRatingsInListView() {
        BookMapperV2 bookMapperV2 = mock(BookMapperV2.class);
        BookQueryService bookQueryService = new BookQueryService(null, bookMapperV2, null, null);
        BookEntity bookEntity = BookEntity.builder().id(1L).build();
        when(bookMapperV2.toDTO(bookEntity)).thenReturn(Book.builder()
                .metadata(BookMetadata.builder()
                        .doubanId("1234")
                        .doubanRating(4.5).doubanReviewCount(1200)
                        .applebooksRating(4.1).applebooksReviewCount(300)
                        .audibleRating(4.7).audibleReviewCount(80)
                        .lubimyczytacRating(3.9)
                        .build())
                .build());

        BookMetadata metadata = bookQueryService.mapEntitiesToDto(List.of(bookEntity), false, 1L)
                .getFirst().getMetadata();

        assertThat(metadata.getDoubanRating()).isEqualTo(4.5);
        assertThat(metadata.getDoubanReviewCount()).isEqualTo(1200);
        assertThat(metadata.getApplebooksRating()).isEqualTo(4.1);
        assertThat(metadata.getApplebooksReviewCount()).isEqualTo(300);
        assertThat(metadata.getAudibleRating()).isEqualTo(4.7);
        assertThat(metadata.getAudibleReviewCount()).isEqualTo(80);
        assertThat(metadata.getLubimyczytacRating()).isEqualTo(3.9);
        // External IDs are still stripped from the list view.
        assertThat(metadata.getDoubanId()).isNull();
    }

    @Test
    void mapEntitiesToDto_leavesMissingRatingsNullAndToleratesMissingMetadata() {
        BookMapperV2 bookMapperV2 = mock(BookMapperV2.class);
        BookQueryService bookQueryService = new BookQueryService(null, bookMapperV2, null, null);
        BookEntity unrated = BookEntity.builder().id(1L).build();
        BookEntity withoutMetadata = BookEntity.builder().id(2L).build();
        when(bookMapperV2.toDTO(unrated)).thenReturn(Book.builder().metadata(BookMetadata.builder().build()).build());
        when(bookMapperV2.toDTO(withoutMetadata)).thenReturn(Book.builder().build());

        List<Book> result = bookQueryService.mapEntitiesToDto(List.of(unrated, withoutMetadata), false, 1L);

        BookMetadata metadata = result.getFirst().getMetadata();
        assertThat(metadata.getDoubanRating()).isNull();
        assertThat(metadata.getDoubanReviewCount()).isNull();
        assertThat(metadata.getApplebooksRating()).isNull();
        assertThat(metadata.getAudibleRating()).isNull();
        assertThat(result.get(1).getMetadata()).isNull();
    }
}
