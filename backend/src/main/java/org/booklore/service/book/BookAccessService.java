package org.booklore.service.book;

import lombok.NonNull;
import lombok.RequiredArgsConstructor;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.ApiError;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.entity.BookEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.restriction.ContentRestrictionService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class BookAccessService {
    private final AuthenticationService authenticationService;
    private final BookRepository bookRepository;
    private final ContentRestrictionService contentRestrictionService;

    @Transactional(readOnly = true)
    public boolean isAccessibleForCurrentUser(
            long bookId
    ) {
        BookLoreUser user = authenticationService.getAuthenticatedUser();

        if (user == null) {
            return false;
        }

        BookEntity book = bookRepository.findByIdWithMetadata(bookId).orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(bookId));

        return isAccessible(user, book);
    }

    @Transactional(readOnly = true)
    public boolean isAccessible(
            @NonNull BookLoreUser user,
            @NonNull BookEntity book
    ) {
        if (user.getPermissions().isAdmin()) {
            return true;
        }

        boolean hasLibraryAccess = user.getAssignedLibraries().stream()
                .anyMatch(library -> library.getId().equals(book.getLibrary().getId()));

        return hasLibraryAccess && contentRestrictionService.isAccessible(book, user.getId());
    }
}
