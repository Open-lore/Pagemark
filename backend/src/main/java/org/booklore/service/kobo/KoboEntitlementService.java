package org.booklore.service.kobo;

import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.mapper.KoboReadingStateMapper;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.kobo.*;
import org.booklore.model.dto.settings.KoboSettings;
import org.booklore.model.entity.*;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.KoboBookFormat;
import org.booklore.model.enums.KoboReadStatus;
import org.booklore.model.enums.ShelfType;
import org.booklore.repository.KoboReadingStateRepository;
import org.booklore.repository.MagicShelfRepository;
import org.booklore.repository.ShelfRepository;
import org.booklore.repository.UserBookFileProgressRepository;
import org.booklore.repository.UserBookProgressRepository;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.book.BookAccessService;
import org.booklore.service.book.BookQueryService;
import org.booklore.service.opds.MagicShelfBookService;
import org.booklore.util.kobo.KoboUrlBuilder;
import org.springframework.stereotype.Service;

import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@AllArgsConstructor
@Service
@Slf4j
@Transactional(readOnly = true)
public class KoboEntitlementService {

    private static final int MAX_MAGIC_SHELF_BOOKS_FOR_KOBO = 250;
    private static final Pattern NON_ALPHANUMERIC_LOWERCASE_PATTERN = Pattern.compile("[^a-z0-9]");
    private static final DateTimeFormatter KOBO_TIMESTAMP_FORMAT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSSSSS'Z'").withZone(ZoneOffset.UTC);
    private final KoboUrlBuilder koboUrlBuilder;
    private final BookAccessService bookAccessService;
    private final BookQueryService bookQueryService;
    private final AppSettingService appSettingService;
    private final KoboCompatibilityService koboCompatibilityService;
    private final UserBookProgressRepository progressRepository;
    private final UserBookFileProgressRepository fileProgressRepository;
    private final KoboReadingStateRepository readingStateRepository;
    private final KoboReadingStateMapper readingStateMapper;
    private final AuthenticationService authenticationService;
    private final KoboReadingStateBuilder readingStateBuilder;
    private final ShelfRepository shelfRepository;
    private final MagicShelfRepository magicShelfRepository;
    private final MagicShelfBookService magicShelfBookService;
    private final KoboSettingsService koboSettingsService;
    private final KoboSpanMapService koboSpanMapService;

    public List<NewEntitlement> generateNewEntitlements(Set<Long> bookIds, String token) {
        List<BookEntity> books = bookQueryService.findAllWithMetadataByIds(bookIds);

        return books.stream()
                .filter(koboCompatibilityService::isBookSupportedForKobo)
                .map(book -> NewEntitlement.builder()
                        .newEntitlement(BookEntitlementContainer.builder()
                                .bookEntitlement(buildBookEntitlement(book, false))
                                .bookMetadata(mapToKoboMetadata(book, token))
                                .readingState(getReadingStateForBook(book))
                                .build())
                        .build())
                .toList();
    }

    public List<? extends Entitlement> generateChangedEntitlements(Set<Long> bookIds, String token, boolean removed) {

        List<BookEntity> books = bookQueryService.findAllWithMetadataByIds(bookIds);


        if (removed) {
            return books.stream()
                    .filter(koboCompatibilityService::isBookSupportedForKobo)
                    .map(book -> {
                        KoboBookMetadata metadata = KoboBookMetadata.builder()
                                .coverImageId(book.getBookCoverHash())
                                .crossRevisionId(String.valueOf(book.getId()))
                                .entitlementId(String.valueOf(book.getId()))
                                .revisionId(String.valueOf(book.getId()))
                                .workId(String.valueOf(book.getId()))
                                .title(String.valueOf(book.getId()))
                                .build();

                        return ChangedEntitlement.builder()
                                .changedEntitlement(BookEntitlementContainer.builder()
                                        .bookEntitlement(buildBookEntitlement(book, removed))
                                        .bookMetadata(metadata)
                                        .build())
                                .build();
                    })
                    .toList();
        }
        return books.stream()
                .filter(bookEntity -> bookEntity.getPrimaryBookFile() != null && bookEntity.getPrimaryBookFile().getBookType() == BookFileType.EPUB)
                .map(book -> ChangedProductMetadata.builder()
                        .changedProductMetadata(BookEntitlementContainer.builder()
                                .bookEntitlement(buildBookEntitlement(book, false))
                                .bookMetadata(mapToKoboMetadata(book, token))
                                .build())
                        .build())
                .toList();
    }

    public List<ChangedReadingState> generateChangedReadingStates(List<UserBookProgressEntity> progressEntries) {
        OffsetDateTime now = getCurrentUtc();
        String timestamp = now.toString();
        Long userId = authenticationService.getAuthenticatedUser().getId();

        Map<Long, Long> syncedEpubFileIdsByBookId = new HashMap<>();
        Map<Long, BookFileEntity> bookFilesByFileId = new HashMap<>();
        for (UserBookProgressEntity entry : progressEntries) {
            BookEntity book = entry.getBook();
            if (book != null) {
                BookFileEntity syncedFile = KoboEpubUtils.getSyncedEpubFile(book);
                if (syncedFile != null) {
                    syncedEpubFileIdsByBookId.putIfAbsent(book.getId(), syncedFile.getId());
                    bookFilesByFileId.putIfAbsent(syncedFile.getId(), syncedFile);
                }
            }
        }

        Map<Long, UserBookFileProgressEntity> fileProgressByFileId = syncedEpubFileIdsByBookId.isEmpty()
                ? Collections.emptyMap()
                : fileProgressRepository.findByUserIdAndBookFileIdIn(userId, syncedEpubFileIdsByBookId.values()).stream()
                        .collect(Collectors.toMap(
                                fp -> fp.getBookFile().getId(),
                                fp -> fp
                        ));

        Map<Long, KoboSpanPositionMap> spanMapsByFileId = bookFilesByFileId.isEmpty()
                ? Collections.emptyMap()
                : koboSpanMapService.getValidMaps(bookFilesByFileId);

        return progressEntries.stream()
                .map(progress -> buildChangedReadingState(
                        progress,
                        fileProgressByFileId.get(syncedEpubFileIdsByBookId.get(progress.getBook().getId())),
                        timestamp,
                        now,
                        spanMapsByFileId))
                .toList();
    }

    public List<KoboTagWrapper> generateTags() {
        Long userId = authenticationService.getAuthenticatedUser().getId();
        Set<Long> koboBookIDs = shelfRepository.findByUserIdAndName(userId, ShelfType.KOBO.getName())
                .orElseThrow(() -> new NoSuchElementException("Kobo shelf not found for user: " + userId))
                .getBookEntities().stream().filter(koboCompatibilityService::isBookSupportedForKobo)
                .map(BookEntity::getId)
                .collect(Collectors.toSet());

        List<KoboTagWrapper> tags = new ArrayList<>();
        // Shelves
        shelfRepository.findByUserId(userId).stream()
                .filter(shelf -> !Objects.equals(shelf.getName(), ShelfType.KOBO.getName()))
                .map(shelf -> buildKoboTag("BL-S-" + shelf.getId(), shelf.getName(), null, null,
                        shelf.getBookEntities().stream().map(BookEntity::getId).toList(), koboBookIDs))
                .forEach(tags::add);

        // Magic Shelves
        magicShelfRepository.findAllByUserId(userId).forEach(magicShelf -> {
            try {
                List<Long> bookIds = magicShelfBookService.getBookIdsByMagicShelfId(userId, magicShelf.getId(), MAX_MAGIC_SHELF_BOOKS_FOR_KOBO);
                tags.add(buildKoboTag("BL-MS-" + magicShelf.getId(), magicShelf.getName(),
                        magicShelf.getCreatedAt().atOffset(ZoneOffset.UTC).toString(), magicShelf.getUpdatedAt().atOffset(ZoneOffset.UTC).toString(),
                        bookIds, koboBookIDs));
            } catch (Exception e) {
                log.warn("Skipping magic shelf '{}' during Kobo tag generation: {}", magicShelf.getName(), e.getMessage());
            }
        });

        log.info("Synced {} tags to Kobo", tags.size());
        return tags;
    }

    private KoboTagWrapper buildKoboTag(String id, String name, String created, String modified, List<Long> bookIds, Set<Long> koboFilterIds) {
        List<KoboTag.KoboTagItem> items = bookIds.stream()
                .filter(koboFilterIds::contains)
                .map(bookId -> KoboTag.KoboTagItem.builder()
                        .revisionId(bookId.toString())
                        .type("ProductRevisionTagItem")
                        .build())
                .toList();

        if (items.isEmpty()) {
            return KoboTagWrapper.builder()
                    .deletedTag(KoboTagWrapper.WrappedTag.builder()
                            .tag(KoboTag.builder()
                                    .id(id)
                                    .lastModified(modified)
                                    .build())
                            .build())
                    .build();
        }

        return KoboTagWrapper.builder()
                .changedTag(KoboTagWrapper.WrappedTag.builder()
                        .tag(KoboTag.builder()
                                .id(id)
                                .name(name)
                                .created(created)
                                .lastModified(modified)
                                .type("UserTag")
                                .items(items)
                                .build())
                        .build())
                .build();
    }

    private ChangedReadingState buildChangedReadingState(UserBookProgressEntity progress,
                                                         UserBookFileProgressEntity fileProgress,
                                                         String fallbackTimestamp,
                                                         OffsetDateTime now,
                                                         Map<Long, KoboSpanPositionMap> preloadedMaps) {
        String entitlementId = String.valueOf(progress.getBook().getId());

        OffsetDateTime bookmarkFallbackTime = progress.getReadStatusModifiedTime() != null
                ? progress.getReadStatusModifiedTime().atOffset(ZoneOffset.UTC)
                : now;

        KoboReadingState.CurrentBookmark bookmark = (progress.getKoboProgressPercent() != null || (progress.getEpubProgressPercent() != null))
                ? readingStateBuilder.buildBookmarkFromProgress(progress, fileProgress, bookmarkFallbackTime, preloadedMaps)
                : readingStateBuilder.buildEmptyBookmark(bookmarkFallbackTime);

        Instant progressInstant = resolveProgressTimestamp(progress, bookmark);
        Instant statusInstant = progress.getReadStatusModifiedTime() != null
                ? progress.getReadStatusModifiedTime()
                : progressInstant;
        Instant stateInstant = maxInstant(progressInstant, statusInstant);

        String stateTimestamp = stateInstant != null ? formatTimestamp(stateInstant) : fallbackTimestamp;
        String statusTimestamp = statusInstant != null ? formatTimestamp(statusInstant) : stateTimestamp;
        String statisticsTimestamp = progressInstant != null ? formatTimestamp(progressInstant) : stateTimestamp;
        String createdTimestamp = progress.getBook().getAddedOn() != null
                ? formatTimestamp(progress.getBook().getAddedOn())
                : stateTimestamp;

        KoboReadingState readingState = KoboReadingState.builder()
                .entitlementId(entitlementId)
                .created(createdTimestamp)
                .lastModified(stateTimestamp)
                .priorityTimestamp(stateTimestamp)
                .statusInfo(readingStateBuilder.buildStatusInfoFromProgress(progress, statusTimestamp))
                .currentBookmark(bookmark)
                .statistics(KoboReadingState.Statistics.builder().lastModified(statisticsTimestamp).build())
                .build();

        return ChangedReadingState.builder()
                .changedReadingState(ChangedReadingState.WrappedReadingState.builder()
                        .readingState(readingState)
                        .build())
                .build();
    }

    private Instant resolveProgressTimestamp(UserBookProgressEntity progress, KoboReadingState.CurrentBookmark bookmark) {
        if (bookmark != null && bookmark.getLastModified() != null && !bookmark.getLastModified().isBlank()) {
            Instant parsed = parseTimestamp(bookmark.getLastModified());
            if (parsed != null) {
                return parsed;
            }
        }
        if (readingStateBuilder.shouldUseWebReaderProgress(progress)) {
            return progress.getLastReadTime();
        }
        return progress.getKoboProgressReceivedTime() != null
                ? progress.getKoboProgressReceivedTime()
                : progress.getLastReadTime();
    }

    private Instant parseTimestamp(String value) {
        try {
            return Instant.parse(value.trim());
        } catch (Exception _) {
            try {
                return OffsetDateTime.parse(value.trim()).toInstant();
            } catch (Exception _) {
                return null;
            }
        }
    }

    private Instant maxInstant(Instant first, Instant second) {
        if (first == null) {
            return second;
        }
        if (second == null) {
            return first;
        }
        return first.isAfter(second) ? first : second;
    }

    private String formatTimestamp(Instant instant) {
        return KOBO_TIMESTAMP_FORMAT.format(instant);
    }

    private KoboReadingState getReadingStateForBook(BookEntity book) {
        OffsetDateTime now = getCurrentUtc();
        String entitlementId = String.valueOf(book.getId());
        Long userId = authenticationService.getAuthenticatedUser().getId();

        KoboReadingState existingState = readingStateRepository.findByEntitlementIdAndUserId(entitlementId, userId)
                .or(() -> readingStateRepository
                        .findFirstByEntitlementIdAndUserIdIsNullOrderByPriorityTimestampDescLastModifiedStringDescIdDesc(
                                entitlementId))
                .map(readingStateMapper::toDto)
                .orElse(null);

        Optional<UserBookProgressEntity> userProgress = progressRepository
                .findByUserIdAndBookIdForKoboSync(userId, book.getId());
        UserBookFileProgressEntity fileProgress = findSyncedEpubFileProgress(userId, book).orElse(null);

        KoboReadingState.CurrentBookmark webReaderBookmark = userProgress
                    .filter(readingStateBuilder::shouldUseWebReaderProgress)
                    .map(progress -> readingStateBuilder.buildBookmarkFromProgress(progress, fileProgress, now))
                    .orElse(null);

        KoboReadingState.CurrentBookmark bookmark = webReaderBookmark != null
                ? webReaderBookmark
                : existingState != null && existingState.getCurrentBookmark() != null
                ? existingState.getCurrentBookmark()
                : userProgress
                .filter(progress -> progress.getKoboProgressPercent() != null || (progress.getEpubProgressPercent() != null))
                .map(progress -> readingStateBuilder.buildBookmarkFromProgress(progress, fileProgress, now))
                .orElseGet(() -> readingStateBuilder.buildEmptyBookmark(now));

        KoboReadingState.StatusInfo statusInfo = userProgress
                .map(progress -> readingStateBuilder.buildStatusInfoFromProgress(progress, now.toString()))
                .orElseGet(() -> KoboReadingState.StatusInfo.builder()
                        .lastModified(now.toString())
                        .status(KoboReadStatus.READY_TO_READ)
                        .timesStartedReading(0)
                        .build());

        return KoboReadingState.builder()
                .entitlementId(entitlementId)
                .created(getCreatedOn(book).toString())
                .lastModified(now.toString())
                .statusInfo(statusInfo)
                .currentBookmark(bookmark)
                .statistics(KoboReadingState.Statistics.builder().lastModified(now.toString()).build())
                .priorityTimestamp(now.toString())
                .build();
    }

    private Optional<UserBookFileProgressEntity> findSyncedEpubFileProgress(Long userId, BookEntity book) {
        BookFileEntity syncedFile = KoboEpubUtils.getSyncedEpubFile(book);
        if (syncedFile == null) {
            return Optional.empty();
        }
        return fileProgressRepository.findByUserIdAndBookFileId(userId, syncedFile.getId());
    }

    private BookEntitlement buildBookEntitlement(BookEntity book, boolean removed) {
        OffsetDateTime now = getCurrentUtc();
        OffsetDateTime createdOn = getCreatedOn(book);

        return BookEntitlement.builder()
                .activePeriod(BookEntitlement.ActivePeriod.builder()
                        .from(now.toString())
                        .build())
                .removed(removed)
                .status("Active")
                .crossRevisionId(String.valueOf(book.getId()))
                .revisionId(String.valueOf(book.getId()))
                .id(String.valueOf(book.getId()))
                .created(createdOn.toString())
                .lastModified(now.toString())
                .build();
    }

    public KoboBookMetadata getMetadataForBook(BookLoreUser user, long bookId, String token) {
        Optional<BookEntity> book = bookQueryService.findAllWithMetadataByIds(Set.of(bookId))
                .stream()
                .filter(koboCompatibilityService::isBookSupportedForKobo)
                .filter(b -> bookAccessService.isAccessible(user, b))
                .findFirst();

        return book
                .map(bookEntity -> mapToKoboMetadata(bookEntity, token))
                .orElse(null);
    }

    private KoboBookMetadata mapToKoboMetadata(BookEntity book, String token) {
        BookMetadataEntity metadata = book.getMetadata();

        KoboBookMetadata.Publisher publisher = KoboBookMetadata.Publisher.builder()
                .name(metadata.getPublisher())
                .imprint(metadata.getPublisher())
                .build();

        List<String> authors = Optional.ofNullable(metadata.getAuthors())
                .map(list -> list.stream().map(AuthorEntity::getName).toList())
                .orElse(Collections.emptyList());

        List<String> categories = Optional.ofNullable(metadata.getCategories())
                .map(list -> list.stream().map(CategoryEntity::getName).toList())
                .orElse(Collections.emptyList());

        KoboBookMetadata.Series series = null;
        if (metadata.getSeriesName() != null && !metadata.getSeriesName().isBlank()) {
            series = KoboBookMetadata.Series.builder()
                    .id("series_" + metadata.getSeriesName().hashCode())
                    .name(metadata.getSeriesName())
                    .number(metadata.getSeriesNumber() != null 
                        ? BigDecimal.valueOf(metadata.getSeriesNumber()).stripTrailingZeros().toPlainString() 
                        : "1")
                    .numberFloat(metadata.getSeriesNumber() != null ? metadata.getSeriesNumber().doubleValue() : 1.0)
                    .build();
        } else {
            series = KoboBookMetadata.Series.builder()
                    .id("")
                    .name("")
                    .number("")
                    .numberFloat(0.0)
                    .build();
        }

        String downloadUrl = koboUrlBuilder.downloadUrl(token, book.getId());

        KoboBookFormat bookFormat = KoboBookFormat.EPUB3;
        KoboSettings koboSettings = appSettingService.getAppSettings().getKoboSettings();

        var primaryFile = book.getPrimaryBookFile();
        if (primaryFile == null) {
            return null;
        }
        boolean isEpubFile = primaryFile.getBookType() == BookFileType.EPUB;
        boolean isCbxFile = primaryFile.getBookType() == BookFileType.CBX;

        if (isEpubFile && primaryFile.isFixedLayout()) {
            bookFormat = KoboBookFormat.EPUB3FL;
        } else if (isEpubFile && koboSettings != null && koboSettings.isConvertToKepub()) {
            bookFormat = KoboBookFormat.KEPUB;
        } else if (koboSettings != null && isCbxFile && koboSettings.isConvertCbxToEpub()) {
            bookFormat = KoboBookFormat.EPUB3;
        }

        return KoboBookMetadata.builder()
                .crossRevisionId(String.valueOf(book.getId()))
                .revisionId(String.valueOf(book.getId()))
                .publisher(publisher)
                .publicationDate(metadata.getPublishedDate() != null
                        ? metadata.getPublishedDate().atStartOfDay().atOffset(ZoneOffset.UTC).toString()
                        : null)
                .isbn(metadata.getIsbn13() != null ? metadata.getIsbn13() : metadata.getIsbn10())
                .genre(categories.isEmpty() ? null : categories.getFirst())
                .slug(metadata.getTitle() != null
                        ? NON_ALPHANUMERIC_LOWERCASE_PATTERN.matcher(metadata.getTitle().toLowerCase()).replaceAll("-")
                        : null)
                .coverImageId(book.getBookCoverHash())
                .workId(String.valueOf(book.getId()))
                .preOrder(false)
                .contributorRoles(Collections.emptyList())
                .entitlementId(String.valueOf(book.getId()))
                .title(metadata.getTitle())
                .subtitle(metadata.getSubtitle())
                .description(metadata.getDescription())
                .contributors(authors)
                .series(series)
                .language(metadata.getLanguage())
                .downloadUrls(List.of(
                        KoboBookMetadata.DownloadUrl.builder()
                                .url(downloadUrl)
                                .format(bookFormat.toString())
                                .size(primaryFile.getFileSizeKb() * 1024)
                                .build()
                ))
                .build();
    }

    private OffsetDateTime getCurrentUtc() {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }

    private OffsetDateTime getCreatedOn(BookEntity book) {
        return book.getAddedOn() != null ? book.getAddedOn().atOffset(ZoneOffset.UTC) : getCurrentUtc();
    }
}
