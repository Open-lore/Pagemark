package org.booklore.service.kobo;

import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.entity.BookEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.book.BookAccessService;
import org.booklore.service.book.BookService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@DisplayName("KoboThumbnailService Tests")
class KoboThumbnailServiceTest {
    @Mock
    private BookAccessService bookAccessService;

    @Mock
    private BookRepository bookRepository;

    @Mock
    private BookService bookService;

    @InjectMocks
    private KoboThumbnailService thumbnailService;

    @Test
    @DisplayName("Should return thumbnail with JPEG content type when image exists")
    void getThumbnail_existingImage() {
        BookLoreUser user = BookLoreUser.builder().build();
        BookEntity book = BookEntity.builder().id(1L).build();
        String coverHash = "abc123hash";
        Resource image = new ByteArrayResource(new byte[]{1, 2, 3}) {
            @Override
            public boolean exists() {
                return true;
            }
        };

        when(bookService.getBookCoverIfPresent(1L)).thenReturn(Optional.of(image));
        when(bookAccessService.isAccessible(any(), any())).thenReturn(true);
        when(bookRepository.findByBookCoverHash(coverHash)).thenReturn(Optional.of(book));

        ResponseEntity<Resource> response = thumbnailService.getThumbnail(user, coverHash);

        assertEquals(200, response.getStatusCode().value());
        assertEquals("image/jpeg", response.getHeaders().getFirst(HttpHeaders.CONTENT_TYPE));
        assertNotNull(response.getBody());
    }

    @Test
    @DisplayName("Should return 404 when book is missing")
    void getThumbnail_missingBook() {
        BookLoreUser user = BookLoreUser.builder().build();

        when(bookRepository.findByBookCoverHash("nonexistent")).thenReturn(Optional.empty());

        ResponseEntity<Resource> response = thumbnailService.getThumbnail(user, "nonexistent");

        assertEquals(404, response.getStatusCode().value());
        assertNull(response.getBody());
    }

    @Test
    @DisplayName("Should return 404 when image is null")
    void getThumbnail_nullImage() {
        BookLoreUser user = BookLoreUser.builder().build();
        BookEntity book = BookEntity.builder().id(1L).build();

        when(bookService.getBookCoverIfPresent(1L)).thenReturn(Optional.empty());
        when(bookAccessService.isAccessible(any(), any())).thenReturn(true);
        when(bookRepository.findByBookCoverHash("nonexistent")).thenReturn(Optional.of(book));

        ResponseEntity<Resource> response = thumbnailService.getThumbnail(user, "nonexistent");

        assertEquals(404, response.getStatusCode().value());
        assertNull(response.getBody());
    }

    @Test
    @DisplayName("Should return 404 when image does not exist")
    void getThumbnail_imageNotExists() {
        BookLoreUser user = BookLoreUser.builder().build();
        BookEntity book = BookEntity.builder().id(1L).build();
        Resource image = mock(Resource.class);

        when(image.exists()).thenReturn(false);
        when(bookService.getBookCoverIfPresent(1L)).thenReturn(Optional.of(image));
        when(bookAccessService.isAccessible(any(), any())).thenReturn(true);
        when(bookRepository.findByBookCoverHash("missing")).thenReturn(Optional.of(book));

        ResponseEntity<Resource> response = thumbnailService.getThumbnail(user, "missing");

        assertEquals(404, response.getStatusCode().value());
    }

    @Test
    @DisplayName("Should return 404 when image is not accessible")
    void getThumbnail_notAccessible() {
        BookLoreUser user = BookLoreUser.builder().build();
        BookEntity book = BookEntity.builder().id(1L).build();
        String coverHash = "unique-hash-456";

        when(bookAccessService.isAccessible(any(), any())).thenReturn(false);
        when(bookRepository.findByBookCoverHash(coverHash)).thenReturn(Optional.of(book));

        ResponseEntity<Resource> response = thumbnailService.getThumbnail(user, coverHash);

        assertEquals(404, response.getStatusCode().value());
    }

    @Test
    @DisplayName("Should pass cover hash to book service")
    void getThumbnail_passesCorrectHash() {
        BookLoreUser user = BookLoreUser.builder().build();
        BookEntity book = BookEntity.builder().id(1L).build();
        String coverHash = "unique-hash-456";

        when(bookService.getBookCoverIfPresent(1L)).thenReturn(Optional.empty());
        when(bookAccessService.isAccessible(any(), any())).thenReturn(true);
        when(bookRepository.findByBookCoverHash(coverHash)).thenReturn(Optional.of(book));

        thumbnailService.getThumbnail(user, coverHash);

        verify(bookService).getBookCoverIfPresent(1L);
    }
}
