package org.booklore.service.kobo;

import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.entity.BookEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.book.BookAccessService;
import org.booklore.service.book.BookService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class KoboThumbnailService {
    private final BookAccessService bookAccessService;
    private final BookRepository bookRepository;
    private final BookService bookService;

    public ResponseEntity<Resource> getThumbnail(BookLoreUser user, String coverHash) {
        BookEntity book = bookRepository.findByBookCoverHash(coverHash)
                .orElse(null);

        if (book == null) {
            log.warn("Book not found for coverHash={}", coverHash);
            return ResponseEntity.notFound().build();
        }

        if (!bookAccessService.isAccessible(user, book)) {
            log.warn("Book not accessible for coverHash={}", coverHash);
            return ResponseEntity.notFound().build();
        }

        Resource image = bookService.getBookCoverIfPresent(book.getId()).orElse(null);

        if (!isValidImage(image)) {
            log.warn("Thumbnail not found for bookId={}", coverHash);
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_TYPE, "image/jpeg")
                .body(image);
    }

    private boolean isValidImage(Resource image) {
        return image != null && image.exists();
    }
}