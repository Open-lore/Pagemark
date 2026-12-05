package org.booklore.service;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.APIException;
import org.booklore.mapper.BookReviewMapper;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.BookReview;
import org.booklore.model.dto.settings.AppSettings;
import org.booklore.model.dto.settings.MetadataPublicReviewsSettings;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.BookReviewEntity;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.repository.BookRepository;
import org.booklore.repository.BookReviewRepository;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.book.BookAccessService;
import org.booklore.service.book.BookReviewService;
import org.booklore.service.metadata.BookReviewUpdateService;
import org.booklore.service.metadata.MetadataRefreshService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookReviewServiceTest {
    @Mock
    private BookAccessService bookAccessService;
    @Mock
    private BookReviewRepository bookReviewRepository;
    @Mock
    private BookReviewMapper mapper;
    @Mock
    private BookReviewUpdateService bookReviewUpdateService;
    @Mock
    private BookRepository bookRepository;
    @Mock
    private AppSettingService appSettingService;
    @Mock
    private MetadataRefreshService metadataRefreshService;
    @Mock
    private AuthenticationService authenticationService;
    @InjectMocks
    private BookReviewService service;

    private BookReview createBookReview(MetadataProvider provider) {
        return BookReview.builder()
            .metadataProvider(provider)
            .reviewerName("Test Reviewer")
            .title("Great Book")
            .rating(4.5f)
            .date(Instant.now())
            .body("Excellent read")
            .build();
    }

    private BookReviewEntity createBookReviewEntity(MetadataProvider provider) {
        return BookReviewEntity.builder()
            .bookMetadata(BookMetadataEntity.builder().bookId(1L).build())
            .metadataProvider(provider)
            .reviewerName("Test Reviewer")
            .title("Great Book")
            .rating(4.5f)
            .date(Instant.now())
            .body("Excellent read")
            .build();
    }

    private BookLoreUser createUser(boolean isAdmin, boolean canManageLibrary) {
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();
        permissions.setAdmin(isAdmin);
        permissions.setCanManageLibrary(canManageLibrary);

        BookLoreUser user = new BookLoreUser();
        user.setPermissions(permissions);
        return user;
    }

    private MetadataPublicReviewsSettings createReviewSettings(boolean enabled, MetadataProvider... providers) {
        Set<MetadataPublicReviewsSettings.ReviewProviderConfig> configs = new HashSet<>();
        for (MetadataProvider provider : providers) {
            MetadataPublicReviewsSettings.ReviewProviderConfig config =
                    MetadataPublicReviewsSettings.ReviewProviderConfig.builder()
                            .provider(provider)
                            .enabled(true)
                            .maxReviews(10).build();
            configs.add(config);
        }

        return MetadataPublicReviewsSettings.builder()
            .downloadEnabled(enabled)
            .autoDownloadEnabled(enabled)
            .providers(configs)
            .build();
    }

    @Test
    void getByBookId_returnsExistingReviews_whenReviewsExist() {
        Long bookId = 1L;
        BookEntity bookEntity = new BookEntity();
        BookReviewEntity entity = createBookReviewEntity(MetadataProvider.Amazon);
        BookReview dto = createBookReview(MetadataProvider.Amazon);
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(true));

        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.of(bookEntity));
        when(bookReviewRepository.findByBookMetadataBookId(bookId))
            .thenReturn(Collections.singletonList(entity));
        when(mapper.toDto(entity)).thenReturn(dto);
        when(appSettingService.getAppSettings()).thenReturn(appSettings);

        List<BookReview> result = service.getByBookId(bookId);

        assertEquals(1, result.size());
        assertEquals(dto, result.getFirst());
        verify(metadataRefreshService, never()).fetchMetadataForBook(anyList(), any(BookEntity.class));
    }

    @Test
    void getByBookId_returnsEmptyList_whenDownloadDisabled() {
        Long bookId = 1L;
        BookEntity bookEntity = new BookEntity();
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(false));

        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.of(bookEntity));
        when(bookReviewRepository.findByBookMetadataBookId(bookId))
            .thenReturn(Collections.emptyList());
        when(appSettingService.getAppSettings()).thenReturn(appSettings);

        List<BookReview> result = service.getByBookId(bookId);

        assertTrue(result.isEmpty());
        verify(metadataRefreshService, never()).fetchMetadataForBook(anyList(), any(BookEntity.class));
    }

    @Test
    void getByBookId_returnsEmptyList_whenUserLacksPermissions() {
        Long bookId = 1L;
        BookEntity bookEntity = new BookEntity();
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(true, MetadataProvider.Amazon));
        BookLoreUser user = createUser(false, false);

        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.of(bookEntity));
        when(bookReviewRepository.findByBookMetadataBookId(bookId))
            .thenReturn(Collections.emptyList());
        when(appSettingService.getAppSettings()).thenReturn(appSettings);
        when(authenticationService.getAuthenticatedUser()).thenReturn(user);

        List<BookReview> result = service.getByBookId(bookId);

        assertTrue(result.isEmpty());
        verify(metadataRefreshService, never()).fetchMetadataForBook(anyList(), any(BookEntity.class));
    }

    @Test
    void getByBookId_fetchesAndSavesReviews_whenAdminUserAndNoExistingReviews() {
        Long bookId = 1L;
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(true, MetadataProvider.Amazon));
        BookLoreUser user = createUser(true, false);
        BookEntity bookEntity = new BookEntity();
        bookEntity.setMetadata(new BookMetadataEntity());
        BookReview freshReview = createBookReview(MetadataProvider.Amazon);
        BookReviewEntity savedEntity = createBookReviewEntity(MetadataProvider.Amazon);

        when(bookReviewRepository.findByBookMetadataBookId(bookId))
            .thenReturn(Collections.emptyList())
            .thenReturn(Collections.singletonList(savedEntity));
        when(appSettingService.getAppSettings()).thenReturn(appSettings);
        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.of(bookEntity));
        when(mapper.toDto(savedEntity)).thenReturn(freshReview);

        Map<MetadataProvider, BookMetadata> metadataMap = new EnumMap<>(MetadataProvider.class);
        metadataMap.put(MetadataProvider.Amazon, BookMetadata.builder()
            .bookReviews(Collections.singletonList(freshReview))
            .build());
        when(metadataRefreshService.fetchMetadataForBook(
            eq(Collections.singletonList(MetadataProvider.Amazon)), eq(bookEntity)))
            .thenReturn(metadataMap);

        List<BookReview> result = service.getByBookId(bookId);

        assertEquals(1, result.size());
        assertEquals(freshReview, result.getFirst());
        verify(bookReviewUpdateService).addReviewsToBook(
            Collections.singletonList(freshReview), bookEntity.getMetadata());
        verify(bookRepository).save(bookEntity);
    }

    @Test
    void getByBookId_fetchesAndSavesReviews_whenLibraryManipulatorAndNoExistingReviews() {
        Long bookId = 1L;
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(true, MetadataProvider.GoodReads));
        BookLoreUser user = createUser(false, true);
        BookEntity bookEntity = new BookEntity();
        bookEntity.setMetadata(new BookMetadataEntity());
        BookReview freshReview = createBookReview(MetadataProvider.GoodReads);
        BookReviewEntity savedEntity = createBookReviewEntity(MetadataProvider.GoodReads);

        when(bookReviewRepository.findByBookMetadataBookId(bookId))
            .thenReturn(Collections.emptyList())
            .thenReturn(Collections.singletonList(savedEntity));
        when(appSettingService.getAppSettings()).thenReturn(appSettings);
        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.of(bookEntity));
        when(mapper.toDto(savedEntity)).thenReturn(freshReview);

        Map<MetadataProvider, BookMetadata> metadataMap = new EnumMap<>(MetadataProvider.class);
        metadataMap.put(MetadataProvider.GoodReads, BookMetadata.builder()
            .bookReviews(Collections.singletonList(freshReview))
            .build());
        when(metadataRefreshService.fetchMetadataForBook(
            eq(Collections.singletonList(MetadataProvider.GoodReads)), eq(bookEntity)))
            .thenReturn(metadataMap);

        List<BookReview> result = service.getByBookId(bookId);

        assertEquals(1, result.size());
        verify(bookReviewUpdateService).addReviewsToBook(anyList(), any());
        verify(bookRepository).save(bookEntity);
    }

    @Test
    void getByBookId_throwsException_whenBookNotFound() {
        Long bookId = 1L;

        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.empty());

        RuntimeException exception = assertThrows(RuntimeException.class,
            () -> service.getByBookId(bookId));

        assertNotNull(exception);
    }

    @Test
    void fetchBookReviews_returnsEmptyList_whenDownloadDisabled() {
        BookEntity bookEntity = new BookEntity();
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(false));

        when(appSettingService.getAppSettings()).thenReturn(appSettings);

        List<BookReview> result = service.fetchBookReviews(bookEntity);

        assertTrue(result.isEmpty());
        verify(metadataRefreshService, never()).fetchMetadataForBook(anyList(), any(BookEntity.class));
    }

    @Test
    void fetchBookReviews_filtersEnabledProviders() {
        BookEntity bookEntity = new BookEntity();
        MetadataPublicReviewsSettings settings = createReviewSettings(true,
            MetadataProvider.Amazon, MetadataProvider.GoodReads);

        // Disable GoodReads
        settings.getProviders().stream()
            .filter(config -> config.getProvider() == MetadataProvider.GoodReads)
            .findFirst()
            .ifPresent(config -> config.setEnabled(false));

        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(settings);

        when(appSettingService.getAppSettings()).thenReturn(appSettings);
        when(metadataRefreshService.fetchMetadataForBook(anyList(), any(BookEntity.class)))
            .thenReturn(Collections.emptyMap());

        service.fetchBookReviews(bookEntity);

        verify(metadataRefreshService).fetchMetadataForBook(
            eq(Collections.singletonList(MetadataProvider.Amazon)), eq(bookEntity));
    }

    @Test
    void fetchBookReviews_aggregatesReviewsFromMultipleProviders() {
        BookEntity bookEntity = new BookEntity();
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(true,
            MetadataProvider.Amazon, MetadataProvider.GoodReads));

        BookReview amazonReview = createBookReview(MetadataProvider.Amazon);
        BookReview goodreadsReview = createBookReview(MetadataProvider.GoodReads);

        Map<MetadataProvider, BookMetadata> metadataMap = new EnumMap<>(MetadataProvider.class);
        metadataMap.put(MetadataProvider.Amazon, BookMetadata.builder()
            .bookReviews(Collections.singletonList(amazonReview))
            .build());
        metadataMap.put(MetadataProvider.GoodReads, BookMetadata.builder()
            .bookReviews(Collections.singletonList(goodreadsReview))
            .build());

        when(appSettingService.getAppSettings()).thenReturn(appSettings);
        when(metadataRefreshService.fetchMetadataForBook(anyList(), any(BookEntity.class)))
            .thenReturn(metadataMap);

        List<BookReview> result = service.fetchBookReviews(bookEntity);

        assertEquals(2, result.size());
        assertTrue(result.contains(amazonReview));
        assertTrue(result.contains(goodreadsReview));
    }

    @Test
    void fetchBookReviews_skipsMetadataWithNullReviews() {
        BookEntity bookEntity = new BookEntity();
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(true, MetadataProvider.Amazon));

        Map<MetadataProvider, BookMetadata> metadataMap = new EnumMap<>(MetadataProvider.class);
        metadataMap.put(MetadataProvider.Amazon, BookMetadata.builder()
            .bookReviews(null)
            .build());

        when(appSettingService.getAppSettings()).thenReturn(appSettings);
        when(metadataRefreshService.fetchMetadataForBook(anyList(), any(BookEntity.class)))
            .thenReturn(metadataMap);

        List<BookReview> result = service.fetchBookReviews(bookEntity);

        assertTrue(result.isEmpty());
    }

    @Test
    void delete_removesReview_whenReviewExists() {
        Long reviewId = 1L;
        BookReviewEntity existing = createBookReviewEntity(MetadataProvider.Amazon);
        BookLoreUser user = createUser(false, false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(bookAccessService.isAccessible(any(), anyLong())).thenReturn(true);
        when(bookReviewRepository.findById(reviewId)).thenReturn(Optional.of(existing));

        service.delete(reviewId);

        verify(bookReviewRepository).deleteById(reviewId);
    }

    @Test
    void delete_throwsException_whenNoAccess() {
        Long reviewId = 1L;
        BookReviewEntity bookReview = createBookReviewEntity(MetadataProvider.Amazon);
        BookLoreUser user = createUser(false, false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(bookAccessService.isAccessible(user, 1L)).thenReturn(false);
        when(bookReviewRepository.findById(reviewId)).thenReturn(Optional.of(bookReview));

        APIException exception = assertThrows(APIException.class,
                () -> service.delete(reviewId));

        assertEquals("Review not found with ID: " + reviewId, exception.getMessage());
        verify(bookReviewRepository, never()).deleteById(reviewId);
    }

    @Test
    void delete_throwsException_whenReviewNotFound() {
        Long reviewId = 1L;
        BookLoreUser user = createUser(false, false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(bookReviewRepository.findById(reviewId)).thenReturn(Optional.empty());

        APIException exception = assertThrows(APIException.class,
            () -> service.delete(reviewId));

        assertEquals("Review not found with ID: " + reviewId, exception.getMessage());
        verify(bookReviewRepository, never()).deleteById(reviewId);
    }

    @Test
    void getByBookId_returnsEmptyList_whenReviewsLocked() {
        Long bookId = 1L;
        BookEntity bookEntity = new BookEntity();
        BookMetadataEntity metadata = new BookMetadataEntity();
        metadata.setReviewsLocked(true);
        bookEntity.setMetadata(metadata);
        AppSettings appSettings = new AppSettings();
        appSettings.setMetadataPublicReviewsSettings(createReviewSettings(true, MetadataProvider.Amazon));

        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.of(bookEntity));
        when(bookReviewRepository.findByBookMetadataBookId(bookId)).thenReturn(Collections.emptyList());
        when(appSettingService.getAppSettings()).thenReturn(appSettings);

        List<BookReview> result = service.getByBookId(bookId);

        assertTrue(result.isEmpty());
        verify(metadataRefreshService, never()).fetchMetadataForBook(anyList(), any(BookEntity.class));
        verify(bookRepository, never()).save(any());
    }

    @Test
    void refreshReviews_skipsRefreshAndKeepsExistingReviews_whenReviewsLocked() {
        Long bookId = 1L;
        BookReviewEntity existing = createBookReviewEntity(MetadataProvider.Amazon);
        BookReview dto = createBookReview(MetadataProvider.Amazon);
        BookMetadataEntity metadata = new BookMetadataEntity();
        metadata.setReviewsLocked(true);
        metadata.setReviews(new HashSet<>(List.of(existing)));
        BookEntity bookEntity = new BookEntity();
        bookEntity.setMetadata(metadata);

        when(bookRepository.findByIdWithMetadata(bookId)).thenReturn(Optional.of(bookEntity));
        when(bookReviewRepository.findByBookMetadataBookId(bookId)).thenReturn(List.of(existing));
        when(mapper.toDto(existing)).thenReturn(dto);

        List<BookReview> result = service.refreshReviews(bookId);

        assertEquals(List.of(dto), result);
        assertEquals(1, metadata.getReviews().size());
        verify(bookReviewRepository, never()).deleteByBookMetadataBookId(anyLong());
        verify(metadataRefreshService, never()).fetchMetadataForBook(anyList(), any(BookEntity.class));
        verify(bookRepository, never()).save(any());
    }
}
