package org.booklore.service.kobo;

import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.BookloreSyncToken;
import org.booklore.model.dto.KoboSyncSettings;
import org.booklore.model.dto.kobo.ChangedReadingState;
import org.booklore.model.dto.kobo.Entitlement;
import org.booklore.model.dto.settings.AppSettings;
import org.booklore.model.dto.settings.KoboSettings;
import org.booklore.model.entity.KoboLibrarySnapshotEntity;
import org.booklore.model.entity.UserBookProgressEntity;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.enums.ReadStatus;
import org.booklore.repository.KoboDeletedBookProgressRepository;
import org.booklore.repository.UserBookProgressRepository;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.util.kobo.BookloreSyncTokenGenerator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("KoboLibrarySyncService Tests")
class KoboLibrarySyncServiceTest {

    @Mock
    private BookloreSyncTokenGenerator tokenGenerator;
    @Mock
    private KoboLibrarySnapshotService koboLibrarySnapshotService;
    @Mock
    private KoboEntitlementService entitlementService;
    @Mock
    private KoboDeletedBookProgressRepository koboDeletedBookProgressRepository;
    @Mock
    private UserBookProgressRepository userBookProgressRepository;
    @Mock
    private KoboServerProxy koboServerProxy;
    @Mock
    private ObjectMapper objectMapper;
    @Mock
    private AppSettingService appSettingService;
    @Mock
    private KoboSettingsService koboSettingsService;

    @InjectMocks
    private KoboLibrarySyncService service;

    private KoboSyncSettings testSettings;

    @BeforeEach
    void setUp() {
        testSettings = new KoboSyncSettings();
        when(koboSettingsService.getCurrentUserSettings()).thenReturn(testSettings);
    }

    @AfterEach
    void tearDown() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Nested
    @DisplayName("Progress Sync Detection")
    class ProgressSyncDetection {

        @Test
        @DisplayName("Should detect unsynced Kobo progress when never sent")
        void needsKoboProgressSync_neverSent() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setKoboProgressReceivedTime(Instant.now());
            progress.setKoboProgressSentTime(null);

            assertTrue(needsKoboProgressSync(progress));
        }

        @Test
        @DisplayName("Should detect unsynced Kobo progress when received after sent")
        void needsKoboProgressSync_receivedAfterSent() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setKoboProgressReceivedTime(Instant.now());
            progress.setKoboProgressSentTime(Instant.now().minusSeconds(60));

            assertTrue(needsKoboProgressSync(progress));
        }

        @Test
        @DisplayName("Should not detect sync needed when sent after received")
        void needsKoboProgressSync_alreadySynced() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setKoboProgressReceivedTime(Instant.now().minusSeconds(60));
            progress.setKoboProgressSentTime(Instant.now());

            assertFalse(needsKoboProgressSync(progress));
        }

        @Test
        @DisplayName("Should not detect sync needed when no progress received")
        void needsKoboProgressSync_noProgressReceived() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setKoboProgressReceivedTime(null);

            assertFalse(needsKoboProgressSync(progress));
        }
    }

    @Nested
    @DisplayName("Status Sync Detection")
    class StatusSyncDetection {

        @Test
        @DisplayName("Should detect unsynced status when never sent")
        void needsStatusSync_neverSent() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setReadStatusModifiedTime(Instant.now());
            progress.setKoboStatusSentTime(null);

            assertTrue(needsStatusSync(progress));
        }

        @Test
        @DisplayName("Should detect unsynced status when modified after sent")
        void needsStatusSync_modifiedAfterSent() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setReadStatusModifiedTime(Instant.now());
            progress.setKoboStatusSentTime(Instant.now().minusSeconds(60));

            assertTrue(needsStatusSync(progress));
        }

        @Test
        @DisplayName("Should not detect status sync when already sent")
        void needsStatusSync_alreadySynced() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setReadStatusModifiedTime(Instant.now().minusSeconds(60));
            progress.setKoboStatusSentTime(Instant.now());

            assertFalse(needsStatusSync(progress));
        }

        @Test
        @DisplayName("Should not detect status sync when no modification time")
        void needsStatusSync_noModificationTime() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setReadStatusModifiedTime(null);

            assertFalse(needsStatusSync(progress));
        }
    }

    @Nested
    @DisplayName("Web Reader Progress Sync")
    class WebReaderProgressSync {

        @Test
        @DisplayName("Should detect web reader progress needing sync when lastReadTime after sent")
        void needsProgressSync_webReaderNewer() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setEpubProgress("epubcfi(/6/4)");
            progress.setEpubProgressPercent(65f);
            progress.setLastReadTime(Instant.now());
            progress.setKoboProgressSentTime(Instant.now().minusSeconds(60));
            progress.setKoboProgressReceivedTime(Instant.now().minusSeconds(120));

            assertTrue(needsProgressSync(progress));
        }

        @Test
        @DisplayName("Should detect href-only web reader progress when lastReadTime after sent")
        void needsProgressSync_webReaderHrefOnly() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setEpubProgressHref("OPS/chapter3.xhtml");
            progress.setEpubProgressPercent(65f);
            progress.setLastReadTime(Instant.now());
            progress.setKoboProgressSentTime(Instant.now().minusSeconds(60));
            progress.setKoboProgressReceivedTime(Instant.now().minusSeconds(120));

            assertTrue(needsProgressSync(progress));
        }

        @Test
        @DisplayName("Should not bounce Kobo progress back immediately")
        void needsProgressSync_preventBounce() {
            UserBookProgressEntity progress = createProgress(1L);
            progress.setEpubProgress("epubcfi(/6/4)");
            progress.setEpubProgressPercent(65f);
            progress.setLastReadTime(Instant.now().minusSeconds(120));
            progress.setKoboProgressSentTime(Instant.now().minusSeconds(60));
            progress.setKoboProgressReceivedTime(Instant.now());

            assertFalse(needsProgressSyncWebReader(progress));
        }
    }

    @Nested
    @DisplayName("Reading State Sent-Time Updates")
    class ReadingStateSentTimeUpdates {

        @Test
        @DisplayName("Should acknowledge observed progress and status versions via targeted repository updates instead of saveAll")
        void syncLibrary_updatesSentTimesWithoutFullEntitySaveAll() {
            RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));

            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            KoboLibrarySnapshotEntity currSnapshot = KoboLibrarySnapshotEntity.builder().id("snap-2").userId(1L).build();
            KoboLibrarySnapshotEntity prevSnapshot = KoboLibrarySnapshotEntity.builder().id("snap-1").userId(1L).build();

            BookloreSyncToken syncToken = new BookloreSyncToken();
            syncToken.setLastSuccessfulSyncPointId("snap-1");

            AppSettings appSettings = new AppSettings();
            KoboSettings koboSettings = new KoboSettings();
            koboSettings.setForwardToKoboStore(false);
            appSettings.setKoboSettings(koboSettings);

            Instant observedKoboTime = Instant.parse("2026-06-15T10:00:00Z");
            Instant observedWebTime = Instant.parse("2026-06-15T10:02:00Z");
            Instant observedStatusTime = Instant.parse("2026-06-15T10:01:00Z");

            UserBookProgressEntity progressOnly = createProgress(101L);
            progressOnly.setId(11L);
            progressOnly.setKoboProgressReceivedTime(observedKoboTime);

            UserBookProgressEntity webProgressNewer = createProgress(103L);
            webProgressNewer.setId(33L);
            webProgressNewer.setKoboProgressReceivedTime(observedKoboTime);
            webProgressNewer.setEpubProgressPercent(72f);
            webProgressNewer.setLastReadTime(observedWebTime);

            UserBookProgressEntity statusOnly = createProgress(102L);
            statusOnly.setId(22L);
            statusOnly.setReadStatus(ReadStatus.READING);
            statusOnly.setReadStatusModifiedTime(observedStatusTime);

            when(tokenGenerator.fromRequestHeaders(any())).thenReturn(syncToken);
            when(tokenGenerator.toBase64(any())).thenReturn("encoded-token");
            when(koboLibrarySnapshotService.findByIdAndUserId(null, 1L)).thenReturn(Optional.empty());
            when(koboLibrarySnapshotService.create(1L)).thenReturn(currSnapshot);
            when(koboLibrarySnapshotService.findByIdAndUserId("snap-1", 1L)).thenReturn(Optional.of(prevSnapshot));
            when(koboLibrarySnapshotService.getNewlyAddedBooks(any(), any(), any(), eq(1L))).thenReturn(Page.empty());
            when(koboLibrarySnapshotService.getChangedBooks(any(), any(), any())).thenReturn(Page.empty());
            when(koboLibrarySnapshotService.getRemovedBooks(any(), any(), eq(1L), any())).thenReturn(Page.empty());
            when(entitlementService.generateNewEntitlements(any(), any())).thenReturn(List.of());
            when(entitlementService.generateChangedEntitlements(any(), any(), anyBoolean())).thenReturn(List.of());
            when(entitlementService.generateTags()).thenReturn(List.of());
            when(appSettingService.getAppSettings()).thenReturn(appSettings);

            List<UserBookProgressEntity> needingSync = List.of(progressOnly, webProgressNewer, statusOnly);
            when(userBookProgressRepository.findAllBooksNeedingKoboSync(1L, "snap-2")).thenReturn(needingSync);
            when(entitlementService.generateChangedReadingStates(needingSync)).thenReturn(
                    List.of(
                            ChangedReadingState.builder().build(),
                            ChangedReadingState.builder().build(),
                            ChangedReadingState.builder().build()));

            ResponseEntity<List<Entitlement>> response = service.syncLibrary(user, "kobo-token");

            assertEquals(200, response.getStatusCode().value());
            assertNotNull(response.getBody());
            assertEquals(3, response.getBody().size());

            verify(userBookProgressRepository, never()).saveAll(any());

            verify(userBookProgressRepository).updateKoboProgressSentTime(11L, observedKoboTime);
            verify(userBookProgressRepository).updateKoboProgressSentTime(33L, observedWebTime);
            verify(userBookProgressRepository, never()).updateKoboProgressSentTime(eq(22L), any());

            verify(userBookProgressRepository).updateKoboStatusSentTime(
                    eq(22L), eq(ReadStatus.READING), eq(observedStatusTime), any(Instant.class));
            verify(userBookProgressRepository, never()).updateKoboStatusSentTime(eq(11L), any(), any(), any());
            verify(userBookProgressRepository, never()).updateKoboStatusSentTime(eq(33L), any(), any(), any());
        }
    }

    private UserBookProgressEntity createProgress(Long bookId) {
        BookEntity book = new BookEntity();
        book.setId(bookId);
        UserBookProgressEntity progress = new UserBookProgressEntity();
        progress.setBook(book);
        return progress;
    }

    private boolean needsStatusSync(UserBookProgressEntity progress) {
        Instant modifiedTime = progress.getReadStatusModifiedTime();
        if (modifiedTime == null) return false;
        Instant sentTime = progress.getKoboStatusSentTime();
        return sentTime == null || modifiedTime.isAfter(sentTime);
    }

    private boolean needsKoboProgressSync(UserBookProgressEntity progress) {
        Instant sentTime = progress.getKoboProgressSentTime();
        Instant receivedTime = progress.getKoboProgressReceivedTime();
        return receivedTime != null && (sentTime == null || receivedTime.isAfter(sentTime));
    }

    private boolean needsProgressSync(UserBookProgressEntity progress) {
        if (needsKoboProgressSync(progress)) return true;

        if (progress.getEpubProgressPercent() != null) {
            Instant sentTime = progress.getKoboProgressSentTime();
            Instant lastReadTime = progress.getLastReadTime();
            if (lastReadTime != null && (sentTime == null || lastReadTime.isAfter(sentTime))) {
                return true;
            }
        }
        return false;
    }

    private boolean needsProgressSyncWebReader(UserBookProgressEntity progress) {
        if (progress.getEpubProgress() == null || progress.getEpubProgressPercent() == null) return false;

        Instant lastReadTime = progress.getLastReadTime();
        Instant sentTime = progress.getKoboProgressSentTime();
        Instant receivedTime = progress.getKoboProgressReceivedTime();

        if (lastReadTime == null) return false;
        if (sentTime != null && !lastReadTime.isAfter(sentTime)) return false;
        return receivedTime == null || lastReadTime.isAfter(receivedTime);
    }
}
