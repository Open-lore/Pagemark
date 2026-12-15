package org.booklore.service.book;


import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.Library;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.UserPermissionsEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.restriction.ContentRestrictionService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class BookAccessServiceTest {
    @Mock
    ContentRestrictionService contentRestrictionService;

    @InjectMocks
    BookAccessService bookAccessService;

    private BookLoreUser getUser(long libraryId, boolean isAdmin) {
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();

        permissions.setAdmin(isAdmin);

        return BookLoreUser.builder()
                .id(1L)
                .assignedLibraries(List.of(Library.builder().id(libraryId).build()))
                .permissions(permissions)
                .build();
    }

    private BookEntity getBook(long libraryId) {
        return BookEntity.builder()
                .id(1L)
                .library(
                        LibraryEntity.builder().id(libraryId).build()
                )
                .build();
    }

    @Test
    void shouldAllowIfLibraryAndContentAcceptable() {
        BookLoreUser user = getUser(1L, false);
        BookEntity book = getBook(1L);

        when(contentRestrictionService.isAccessible(book, user.getId())).thenReturn(true);

        assertThat(bookAccessService.isAccessible(user, book)).isTrue();
    }

    @Test
    void shouldNotAllowIfLibraryDoesNotMatch() {
        BookLoreUser user = getUser(1L, false);
        BookEntity book = getBook(2L);

        assertThat(bookAccessService.isAccessible(user, book)).isFalse();

        // Should never get to calling this.
        verify(contentRestrictionService, never()).isAccessible(book, 1L);
    }

    @Test
    void shouldNotAllowIfContentIsRestricted() {
        BookLoreUser user = getUser(1L, false);
        BookEntity book = getBook(1L);

        when(contentRestrictionService.isAccessible(book, user.getId())).thenReturn(false);

        assertThat(bookAccessService.isAccessible(user, book)).isFalse();
    }

    @Test
    void shouldAllowAdminAccessNoMatterWhat() {
        BookLoreUser user = getUser(1L, true);
        BookEntity book = getBook(2L);

        assertThat(bookAccessService.isAccessible(user, book)).isTrue();

        verify(contentRestrictionService, never()).isAccessible(any(), any());
    }
}
