package org.booklore.service.metadata;

import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.tuple.Pair;
import org.booklore.config.AppProperties;
import org.booklore.exception.ApiError;
import org.booklore.model.MetadataClearFlags;
import org.booklore.model.MetadataUpdateContext;
import org.booklore.model.MetadataUpdateWrapper;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.ComicMetadata;
import org.booklore.model.dto.FileMoveResult;
import org.booklore.model.dto.settings.MetadataPersistenceSettings;
import org.booklore.model.entity.*;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.ComicCreatorRole;
import org.booklore.model.enums.MetadataReplaceMode;
import org.booklore.repository.*;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.file.BookFileMutationGuard;
import org.booklore.service.file.FileFingerprint;
import org.booklore.service.file.FileMoveService;
import org.booklore.service.metadata.sidecar.SidecarMetadataWriter;
import org.booklore.service.metadata.writer.MetadataWriterFactory;
import org.booklore.service.watcher.BookFileEventSuppression;
import org.booklore.util.BookCoverUtils;
import org.booklore.util.FileService;
import org.booklore.util.MetadataChangeDetector;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.io.File;
import java.net.InetAddress;
import java.net.URI;
import java.nio.file.LinkOption;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Consumer;
import java.util.function.Supplier;
import java.util.stream.Collectors;

@Slf4j
@Service
@AllArgsConstructor
public class BookMetadataUpdater {

    private static final int MAX_AUTHOR_NAME_LENGTH = 255;

    private final AuthorRepository authorRepository;
    private final CategoryRepository categoryRepository;
    private final MoodRepository moodRepository;
    private final TagRepository tagRepository;
    private final BookRepository bookRepository;
    private final ComicMetadataRepository comicMetadataRepository;
    private final ComicCharacterRepository comicCharacterRepository;
    private final ComicTeamRepository comicTeamRepository;
    private final ComicLocationRepository comicLocationRepository;
    private final ComicCreatorRepository comicCreatorRepository;
    private final AppProperties appProperties;
    private final FileService fileService;
    private final MetadataMatchService metadataMatchService;
    private final AppSettingService appSettingService;
    private final MetadataWriterFactory metadataWriterFactory;
    private final BookReviewUpdateService bookReviewUpdateService;
    private final FileMoveService fileMoveService;
    private final SidecarMetadataWriter sidecarMetadataWriter;
    private final BookFileMutationGuard bookFileMutationGuard;
    private final BookFileEventSuppression bookFileEventSuppression;

    @Transactional
    public void setBookMetadata(MetadataUpdateContext context) {
        bookFileMutationGuard.beforeMutation();
        BookEntity bookEntity = context.getBookEntity();
        MetadataUpdateWrapper wrapper = context.getMetadataUpdateWrapper();
        boolean mergeCategories = context.isMergeCategories();
        boolean mergeMoods = context.isMergeMoods();
        boolean mergeTags = context.isMergeTags();
        boolean updateThumbnail = context.isUpdateThumbnail();
        MetadataReplaceMode replaceMode = context.getReplaceMode();
        boolean databaseOnly = context.isDatabaseOnly();
        if (databaseOnly && context.isFailOnFileWriteError()) {
            throw new IllegalArgumentException("Database-only updates cannot require file writes");
        }
        boolean userEdit = context.isUserEdit();

        Long bookId = bookEntity.getId();
        BookMetadata newMetadata = wrapper.getMetadata();

        if (newMetadata == null) {
            log.warn("Metadata is null for book ID {}. Skipping update.", bookId);
            return;
        }

        if (!StringUtils.hasText(newMetadata.getSeriesName())) {
            newMetadata.setSeriesNumber(null);
        }

        MetadataClearFlags clearFlags = wrapper.getClearFlags();
        BookMetadataEntity metadata = bookEntity.getMetadata();

        LocalDate publishedDate = newMetadata.getPublishedDate();
        if (publishedDate != null
                && (publishedDate.getYear() < 1000 || publishedDate.getYear() > LocalDate.now().getYear() + 1)) {
            log.warn("Ignoring implausible publication date {} from {} for book ID {}",
                    publishedDate, newMetadata.getProvider(), bookId);
            newMetadata.setPublishedDate(metadata.getPublishedDate());
        }

        if (!userEdit && metadata.areAllFieldsLocked()) {
            log.debug("All fields are locked for book ID {}. Skipping update.", bookId);
            return;
        }

        var primaryFile = bookEntity.getPrimaryBookFile();
        BookFileType bookType = primaryFile != null ? primaryFile.getBookType() : null;
        boolean coverLocked = bookType == BookFileType.AUDIOBOOK
                ? Boolean.TRUE.equals(metadata.getAudiobookCoverLocked())
                : Boolean.TRUE.equals(metadata.getCoverLocked());
        boolean thumbnailRequiresUpdate = !databaseOnly
                && updateThumbnail
                && StringUtils.hasText(newMetadata.getThumbnailUrl())
                && (userEdit || !coverLocked);
        boolean reviewsRequireUpdate = (userEdit || !Boolean.TRUE.equals(metadata.getReviewsLocked()))
                && ((clearFlags != null && clearFlags.isReviews())
                        || (newMetadata.getBookReviews() != null && !newMetadata.getBookReviews().isEmpty()));
        String backCoverUrl = metadata.getBackCoverUrl();
        if (clearFlags != null && clearFlags.isBackCoverUrl()) {
            backCoverUrl = null;
        } else if (StringUtils.hasText(newMetadata.getBackCoverUrl())
                && (replaceMode != MetadataReplaceMode.REPLACE_MISSING || backCoverUrl == null)) {
            backCoverUrl = normalizeBackCoverUrl(newMetadata.getBackCoverUrl());
        }
        boolean hasMetadataChanges = !Objects.equals(backCoverUrl, metadata.getBackCoverUrl())
                || (databaseOnly && replaceMode != MetadataReplaceMode.REPLACE_ALL
                ? MetadataChangeDetector.isDifferentWhenProvided(newMetadata, metadata, clearFlags)
                : MetadataChangeDetector.isDifferent(newMetadata, metadata, clearFlags, userEdit));
        if (hasMetadataChanges) {
            bookEntity.setMetadataLookupFailed(false);
        }
        if (!thumbnailRequiresUpdate && !reviewsRequireUpdate && !hasMetadataChanges) {
            log.info("No changes in metadata for book ID {}. Skipping update.", bookId);
            return;
        }

        MetadataPersistenceSettings settings = databaseOnly ? null : appSettingService.getAppSettings().getMetadataPersistenceSettings();
        MetadataPersistenceSettings.SaveToOriginalFile writeToFile = databaseOnly ? null : settings.getSaveToOriginalFile();

        boolean hasValueChangesForFileWrite = !databaseOnly
                && MetadataChangeDetector.hasValueChangesForFileWrite(newMetadata, metadata, clearFlags, userEdit);
        if (context.isFailOnFileWriteError()) {
            validateStrictFileWrite(context, bookEntity, primaryFile, bookType, writeToFile, settings,
                    hasValueChangesForFileWrite);
        }

        updateBasicFields(newMetadata, metadata, clearFlags, replaceMode, userEdit);
        metadata.setBackCoverUrl(backCoverUrl);
        if (!StringUtils.hasText(metadata.getSeriesName())) {
            metadata.setSeriesNumber(null);
        }
        updateAuthorsIfNeeded(newMetadata, metadata, clearFlags, mergeCategories, replaceMode, userEdit);
        updateCategoriesIfNeeded(newMetadata, metadata, clearFlags, mergeCategories, replaceMode, userEdit);
        updateMoodsIfNeeded(newMetadata, metadata, clearFlags, mergeMoods, replaceMode, userEdit);
        updateTagsIfNeeded(newMetadata, metadata, clearFlags, mergeTags, replaceMode, userEdit);
        bookReviewUpdateService.updateBookReviews(newMetadata, metadata, clearFlags, mergeCategories, userEdit);
        boolean hasUpdatedThumbnail = thumbnailRequiresUpdate && updateThumbnail(bookId, bookEntity, newMetadata, bookType);
        updateAudiobookMetadataIfNeeded(bookEntity, newMetadata, metadata, clearFlags, replaceMode, userEdit);
        updateComicMetadataIfNeeded(newMetadata, metadata, replaceMode, userEdit);
        if (userEdit) {
            updateLocks(newMetadata, metadata);
        }

        bookEntity.setMetadataUpdatedAt(Instant.now());
        bookRepository.save(bookEntity);
        try {
            Float score = metadataMatchService.calculateMatchScore(bookEntity);
            bookEntity.setMetadataMatchScore(score);
        } catch (Exception e) {
            log.warn("Failed to calculate metadata match score for book ID {}: {}", bookId, e.getMessage());
        }

        if (databaseOnly) {
            return;
        }

        if (appProperties.isLocalStorage() && primaryFile != null && bookType != null && ((writeToFile.isAnyFormatEnabled() && hasValueChangesForFileWrite) || hasUpdatedThumbnail)) {
            metadataWriterFactory.getWriter(bookType).ifPresent(writer -> {
                try {
                    File file = bookEntity.getFullFilePath().toFile();
                    bookFileEventSuppression.suppress(file.toPath(), Duration.ofMinutes(2), file.isDirectory());

                    if (hasUpdatedThumbnail) {
                        Path imagePath;
                        if (bookType == BookFileType.AUDIOBOOK) {
                            imagePath = Path.of(fileService.getAudiobookCoverFile(bookEntity.getId()));
                        } else {
                            imagePath = Path.of(fileService.getCoverFile(bookEntity.getId()));
                        }
                        byte[] coverContents = Files.readAllBytes(imagePath);
                        writer.replaceCoverImageFromBytes(file, coverContents);
                    }

                    if (context.isFailOnFileWriteError()) {
                        try {
                            writer.saveMetadataToFileStrict(file, metadata, clearFlags);
                        } catch (Exception e) {
                            throw new StrictMetadataWriteException("Failed to persist EPUB metadata for book ID " + bookId, e);
                        }
                    } else {
                        writer.saveMetadataToFile(file, metadata, clearFlags);
                    }
                    updateFileNameIfConverted(primaryFile, file.toPath());
                    String newHash = file.isDirectory()
                            ? FileFingerprint.generateFolderHash(bookEntity.getFullFilePath())
                            : FileFingerprint.generateHash(bookEntity.getFullFilePath());
                    bookEntity.setMetadataForWriteUpdatedAt(Instant.now());
                    primaryFile.setCurrentHash(newHash);
                    bookRepository.save(bookEntity);
                } catch (Exception e) {
                    if (context.isFailOnFileWriteError()) {
                        if (e instanceof RuntimeException runtimeException) {
                            throw runtimeException;
                        }
                        throw new StrictMetadataWriteException("Failed to persist EPUB metadata for book ID " + bookId, e);
                    }
                    log.warn("Failed to write metadata for book ID {}: {}", bookId, e.getMessage());
                }
            });
        } else if (context.isFailOnFileWriteError() && hasValueChangesForFileWrite) {
            throw new StrictMetadataWriteException("EPUB metadata persistence was not attempted for book ID " + bookId);
        }

        if (context.isFailOnFileWriteError()) {
            return;
        }

        if (sidecarMetadataWriter.isWriteOnUpdateEnabled()) {
            try {
                sidecarMetadataWriter.writeSidecarMetadata(bookEntity);
            } catch (Exception e) {
                log.warn("Failed to write sidecar metadata for book ID {}: {}", bookId, e.getMessage());
            }
        }

        boolean moveFilesToLibraryPattern = settings.isMoveFilesToLibraryPattern();
        if (moveFilesToLibraryPattern && primaryFile != null) {
            try {
                BookEntity book = metadata.getBook();
                FileMoveResult result = fileMoveService.moveSingleFile(book);
                if (result.isMoved()) {
                    var bookPrimaryFile = book.getPrimaryBookFile();
                    if (bookPrimaryFile != null) {
                        bookPrimaryFile.setFileName(result.getNewFileName());
                        bookPrimaryFile.setFileSubPath(result.getNewFileSubPath());
                    }
                }
            } catch (Exception e) {
                log.warn("Failed to move files for book ID {} after metadata update: {}", bookId, e.getMessage());
            }
        }
    }

    private void validateStrictFileWrite(MetadataUpdateContext context, BookEntity bookEntity,
                                         BookFileEntity primaryFile, BookFileType bookType,
                                         MetadataPersistenceSettings.SaveToOriginalFile writeToFile,
                                         MetadataPersistenceSettings settings, boolean hasFileChanges) {
        if (!appProperties.isLocalStorage() || primaryFile == null || bookType != BookFileType.EPUB
                || context.isUpdateThumbnail()) {
            throw new StrictMetadataWriteException("Strict file updates require a local EPUB and no cover update");
        }
        if (settings.isMoveFilesToLibraryPattern() || sidecarMetadataWriter.isWriteOnUpdateEnabled()) {
            throw new StrictMetadataWriteException("Strict file updates do not support automatic moves or sidecar writes");
        }
        if (writeToFile == null || writeToFile.getEpub() == null || !writeToFile.getEpub().isEnabled()) {
            throw new StrictMetadataWriteException("EPUB metadata persistence is disabled");
        }
        if (!hasFileChanges) {
            throw new StrictMetadataWriteException("The update contains no EPUB-persistable metadata changes");
        }
        Path file = bookEntity.getFullFilePath();
        if (file == null || !Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) {
            throw new StrictMetadataWriteException("The primary EPUB is missing or is not a regular file");
        }
        var writer = metadataWriterFactory.getWriter(BookFileType.EPUB)
                .orElseThrow(() -> new StrictMetadataWriteException("No EPUB metadata writer is available"));
        if (!writer.shouldSaveMetadataToFile(file.toFile())) {
            throw new StrictMetadataWriteException("The EPUB is not eligible for metadata persistence");
        }
    }

    private static final class StrictMetadataWriteException extends IllegalStateException {
        private StrictMetadataWriteException(String message) {
            super(message);
        }

        private StrictMetadataWriteException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    private void updateBasicFields(BookMetadata m, BookMetadataEntity e, MetadataClearFlags clear, MetadataReplaceMode replaceMode) {
        if (clear == null) {
            clear = new MetadataClearFlags();
        }
        handleFieldUpdate(e.getTitleLocked(), clear.isTitle(), m.getTitle(), v -> e.setTitle(nullIfBlank(v)), e::getTitle, replaceMode);
        handleFieldUpdate(e.getSubtitleLocked(), clear.isSubtitle(), m.getSubtitle(), v -> e.setSubtitle(nullIfBlank(v)), e::getSubtitle, replaceMode);
        handleFieldUpdate(e.getPublisherLocked(), clear.isPublisher(), m.getPublisher(), v -> e.setPublisher(nullIfBlank(v)), e::getPublisher, replaceMode);
        handleFieldUpdate(e.getPublishedDateLocked(), clear.isPublishedDate(), m.getPublishedDate(), e::setPublishedDate, e::getPublishedDate, replaceMode);
        handleFieldUpdate(e.getDescriptionLocked(), clear.isDescription(), m.getDescription(), v -> e.setDescription(nullIfBlank(v)), e::getDescription, replaceMode);
        handleFieldUpdate(e.getSeriesNameLocked(), clear.isSeriesName(), m.getSeriesName(), e::setSeriesName, e::getSeriesName, replaceMode);
        handleFieldUpdate(e.getSeriesNumberLocked(), clear.isSeriesNumber(), m.getSeriesNumber(), e::setSeriesNumber, e::getSeriesNumber, replaceMode);
        handleFieldUpdate(e.getSeriesTotalLocked(), clear.isSeriesTotal(), m.getSeriesTotal(), e::setSeriesTotal, e::getSeriesTotal, replaceMode);
        handleFieldUpdate(e.getIsbn13Locked(), clear.isIsbn13(), m.getIsbn13(), v -> e.setIsbn13(nullIfBlank(v)), e::getIsbn13, replaceMode);
        handleFieldUpdate(e.getIsbn10Locked(), clear.isIsbn10(), m.getIsbn10(), v -> e.setIsbn10(nullIfBlank(v)), e::getIsbn10, replaceMode);
        handleFieldUpdate(e.getOpenlibraryIdLocked(), clear.isOpenlibraryId(), m.getOpenlibraryId(), v -> e.setOpenlibraryId(nullIfBlank(v)), e::getOpenlibraryId, replaceMode);
        handleFieldUpdate(e.getAsinLocked(), clear.isAsin(), m.getAsin(), v -> e.setAsin(nullIfBlank(v)), e::getAsin, replaceMode);
        handleFieldUpdate(e.getGoodreadsIdLocked(), clear.isGoodreadsId(), m.getGoodreadsId(), v -> e.setGoodreadsId(nullIfBlank(v)), e::getGoodreadsId, replaceMode);
        handleFieldUpdate(e.getBabelioUrlLocked(), clear.isBabelioUrl(), m.getBabelioUrl(), v -> e.setBabelioUrl(normalizeBabelioUrl(v)), e::getBabelioUrl, replaceMode);
        handleFieldUpdate(e.getComicvineIdLocked(), clear.isComicvineId(), m.getComicvineId(), v -> e.setComicvineId(nullIfBlank(v)), e::getComicvineId, replaceMode);
        handleFieldUpdate(e.getHardcoverIdLocked(), clear.isHardcoverId(), m.getHardcoverId(), v -> e.setHardcoverId(nullIfBlank(v)), e::getHardcoverId, replaceMode);
        handleFieldUpdate(e.getHardcoverBookIdLocked(), clear.isHardcoverBookId(), m.getHardcoverBookId(), e::setHardcoverBookId, e::getHardcoverBookId, replaceMode);
        handleFieldUpdate(e.getGoogleIdLocked(), clear.isGoogleId(), m.getGoogleId(), v -> e.setGoogleId(nullIfBlank(v)), e::getGoogleId, replaceMode);
        handleFieldUpdate(e.getPageCountLocked(), clear.isPageCount(), m.getPageCount(), e::setPageCount, e::getPageCount, replaceMode);
        handleFieldUpdate(null, clear.isRating(), m.getRating(), e::setRating, e::getRating, replaceMode);
        handleFieldUpdate(null, clear.isReviewCount(), m.getReviewCount(), e::setReviewCount, e::getReviewCount, replaceMode);
        handleFieldUpdate(e.getLanguageLocked(), clear.isLanguage(), m.getLanguage(), v -> e.setLanguage(nullIfBlank(v)), e::getLanguage, replaceMode);
        handleFieldUpdate(e.getAmazonRatingLocked(), clear.isAmazonRating(), m.getAmazonRating(), e::setAmazonRating, e::getAmazonRating, replaceMode);
        handleFieldUpdate(e.getAmazonReviewCountLocked(), clear.isAmazonReviewCount(), m.getAmazonReviewCount(), e::setAmazonReviewCount, e::getAmazonReviewCount, replaceMode);
        handleFieldUpdate(e.getGoodreadsRatingLocked(), clear.isGoodreadsRating(), m.getGoodreadsRating(), e::setGoodreadsRating, e::getGoodreadsRating, replaceMode);
        handleFieldUpdate(e.getGoodreadsReviewCountLocked(), clear.isGoodreadsReviewCount(), m.getGoodreadsReviewCount(), e::setGoodreadsReviewCount, e::getGoodreadsReviewCount, replaceMode);
        handleFieldUpdate(e.getHardcoverRatingLocked(), clear.isHardcoverRating(), m.getHardcoverRating(), e::setHardcoverRating, e::getHardcoverRating, replaceMode);
        handleFieldUpdate(e.getHardcoverReviewCountLocked(), clear.isHardcoverReviewCount(), m.getHardcoverReviewCount(), e::setHardcoverReviewCount, e::getHardcoverReviewCount, replaceMode);
        handleFieldUpdate(e.getLubimyczytacIdLocked(), clear.isLubimyczytacId(), m.getLubimyczytacId(), v -> e.setLubimyczytacId(nullIfBlank(v)), () -> e.getLubimyczytacId(), replaceMode);
        handleFieldUpdate(e.getLubimyczytacRatingLocked(), clear.isLubimyczytacRating(), m.getLubimyczytacRating(), v -> e.setLubimyczytacRating(v), () -> e.getLubimyczytacRating(), replaceMode);
        handleFieldUpdate(e.getRanobedbIdLocked(), clear.isRanobedbId(), m.getRanobedbId(), v -> e.setRanobedbId(nullIfBlank(v)), e::getRanobedbId, replaceMode);
        handleFieldUpdate(e.getRanobedbRatingLocked(), clear.isRanobedbRating(), m.getRanobedbRating(), e::setRanobedbRating, e::getRanobedbRating, replaceMode);
        handleFieldUpdate(e.getAudibleIdLocked(), clear.isAudibleId(), m.getAudibleId(), v -> e.setAudibleId(nullIfBlank(v)), e::getAudibleId, replaceMode);
        handleFieldUpdate(e.getAudibleRatingLocked(), clear.isAudibleRating(), m.getAudibleRating(), e::setAudibleRating, e::getAudibleRating, replaceMode);
        handleFieldUpdate(e.getAudibleReviewCountLocked(), clear.isAudibleReviewCount(), m.getAudibleReviewCount(), e::setAudibleReviewCount, e::getAudibleReviewCount, replaceMode);
        handleFieldUpdate(e.getApplebooksIdLocked(), clear.isApplebooksId(), m.getApplebooksId(), v -> e.setApplebooksId(nullIfBlank(v)), e::getApplebooksId, replaceMode);
        handleFieldUpdate(e.getApplebooksRatingLocked(), clear.isApplebooksRating(), m.getApplebooksRating(), e::setApplebooksRating, e::getApplebooksRating, replaceMode);
        handleFieldUpdate(e.getApplebooksReviewCountLocked(), clear.isApplebooksReviewCount(), m.getApplebooksReviewCount(), e::setApplebooksReviewCount, e::getApplebooksReviewCount, replaceMode);
        handleFieldUpdate(e.getDoubanIdLocked(), clear.isDoubanId(), m.getDoubanId(), v -> e.setDoubanId(nullIfBlank(v)), e::getDoubanId, replaceMode);
        handleFieldUpdate(e.getDoubanRatingLocked(), clear.isDoubanRating(), m.getDoubanRating(), e::setDoubanRating, e::getDoubanRating, replaceMode);
        handleFieldUpdate(e.getDoubanReviewCountLocked(), clear.isDoubanReviewCount(), m.getDoubanReviewCount(), e::setDoubanReviewCount, e::getDoubanReviewCount, replaceMode);
        handleFieldUpdate(e.getAgeRatingLocked(), clear.isAgeRating(), m.getAgeRating(), e::setAgeRating, e::getAgeRating, replaceMode);
        handleFieldUpdate(e.getContentRatingLocked(), clear.isContentRating(), m.getContentRating(), v -> e.setContentRating(nullIfBlank(v)), e::getContentRating, replaceMode);
    }

    private void updateBasicFields(BookMetadata m, BookMetadataEntity e, MetadataClearFlags clear, MetadataReplaceMode replaceMode, boolean userEdit) {
        if (clear == null) {
            clear = new MetadataClearFlags();
        }
        handleFieldUpdate(e.getTitleLocked(), clear.isTitle(), m.getTitle(), v -> e.setTitle(nullIfBlank(v)), e::getTitle, replaceMode, userEdit);
        handleFieldUpdate(e.getSubtitleLocked(), clear.isSubtitle(), m.getSubtitle(), v -> e.setSubtitle(nullIfBlank(v)), e::getSubtitle, replaceMode, userEdit);
        handleFieldUpdate(e.getPublisherLocked(), clear.isPublisher(), m.getPublisher(), v -> e.setPublisher(nullIfBlank(v)), e::getPublisher, replaceMode, userEdit);
        handleFieldUpdate(e.getPublishedDateLocked(), clear.isPublishedDate(), m.getPublishedDate(), e::setPublishedDate, e::getPublishedDate, replaceMode, userEdit);
        handleFieldUpdate(e.getDescriptionLocked(), clear.isDescription(), m.getDescription(), v -> e.setDescription(nullIfBlank(v)), e::getDescription, replaceMode, userEdit);
        handleFieldUpdate(e.getSeriesNameLocked(), clear.isSeriesName(), m.getSeriesName(), e::setSeriesName, e::getSeriesName, replaceMode, userEdit);
        handleFieldUpdate(e.getSeriesNumberLocked(), clear.isSeriesNumber(), m.getSeriesNumber(), e::setSeriesNumber, e::getSeriesNumber, replaceMode, userEdit);
        handleFieldUpdate(e.getSeriesTotalLocked(), clear.isSeriesTotal(), m.getSeriesTotal(), e::setSeriesTotal, e::getSeriesTotal, replaceMode, userEdit);
        handleFieldUpdate(e.getIsbn13Locked(), clear.isIsbn13(), m.getIsbn13(), v -> e.setIsbn13(nullIfBlank(v)), e::getIsbn13, replaceMode, userEdit);
        handleFieldUpdate(e.getIsbn10Locked(), clear.isIsbn10(), m.getIsbn10(), v -> e.setIsbn10(nullIfBlank(v)), e::getIsbn10, replaceMode, userEdit);
        handleFieldUpdate(e.getOpenlibraryIdLocked(), clear.isOpenlibraryId(), m.getOpenlibraryId(), v -> e.setOpenlibraryId(nullIfBlank(v)), e::getOpenlibraryId, replaceMode, userEdit);
        handleFieldUpdate(e.getAsinLocked(), clear.isAsin(), m.getAsin(), v -> e.setAsin(nullIfBlank(v)), e::getAsin, replaceMode, userEdit);
        handleFieldUpdate(e.getGoodreadsIdLocked(), clear.isGoodreadsId(), m.getGoodreadsId(), v -> e.setGoodreadsId(nullIfBlank(v)), e::getGoodreadsId, replaceMode, userEdit);
        handleFieldUpdate(e.getBabelioUrlLocked(), clear.isBabelioUrl(), m.getBabelioUrl(), v -> e.setBabelioUrl(normalizeBabelioUrl(v)), e::getBabelioUrl, replaceMode, userEdit);
        handleFieldUpdate(e.getComicvineIdLocked(), clear.isComicvineId(), m.getComicvineId(), v -> e.setComicvineId(nullIfBlank(v)), e::getComicvineId, replaceMode, userEdit);
        handleFieldUpdate(e.getHardcoverIdLocked(), clear.isHardcoverId(), m.getHardcoverId(), v -> e.setHardcoverId(nullIfBlank(v)), e::getHardcoverId, replaceMode, userEdit);
        handleFieldUpdate(e.getHardcoverBookIdLocked(), clear.isHardcoverBookId(), m.getHardcoverBookId(), e::setHardcoverBookId, e::getHardcoverBookId, replaceMode, userEdit);
        handleFieldUpdate(e.getGoogleIdLocked(), clear.isGoogleId(), m.getGoogleId(), v -> e.setGoogleId(nullIfBlank(v)), e::getGoogleId, replaceMode, userEdit);
        handleFieldUpdate(e.getPageCountLocked(), clear.isPageCount(), m.getPageCount(), e::setPageCount, e::getPageCount, replaceMode, userEdit);
        handleFieldUpdate(null, clear.isRating(), m.getRating(), e::setRating, e::getRating, replaceMode, userEdit);
        handleFieldUpdate(null, clear.isReviewCount(), m.getReviewCount(), e::setReviewCount, e::getReviewCount, replaceMode, userEdit);
        handleFieldUpdate(e.getLanguageLocked(), clear.isLanguage(), m.getLanguage(), v -> e.setLanguage(nullIfBlank(v)), e::getLanguage, replaceMode, userEdit);
        handleFieldUpdate(e.getAmazonRatingLocked(), clear.isAmazonRating(), m.getAmazonRating(), e::setAmazonRating, e::getAmazonRating, replaceMode, userEdit);
        handleFieldUpdate(e.getAmazonReviewCountLocked(), clear.isAmazonReviewCount(), m.getAmazonReviewCount(), e::setAmazonReviewCount, e::getAmazonReviewCount, replaceMode, userEdit);
        handleFieldUpdate(e.getGoodreadsRatingLocked(), clear.isGoodreadsRating(), m.getGoodreadsRating(), e::setGoodreadsRating, e::getGoodreadsRating, replaceMode, userEdit);
        handleFieldUpdate(e.getGoodreadsReviewCountLocked(), clear.isGoodreadsReviewCount(), m.getGoodreadsReviewCount(), e::setGoodreadsReviewCount, e::getGoodreadsReviewCount, replaceMode, userEdit);
        handleFieldUpdate(e.getHardcoverRatingLocked(), clear.isHardcoverRating(), m.getHardcoverRating(), e::setHardcoverRating, e::getHardcoverRating, replaceMode, userEdit);
        handleFieldUpdate(e.getHardcoverReviewCountLocked(), clear.isHardcoverReviewCount(), m.getHardcoverReviewCount(), e::setHardcoverReviewCount, e::getHardcoverReviewCount, replaceMode, userEdit);
        handleFieldUpdate(e.getLubimyczytacIdLocked(), clear.isLubimyczytacId(), m.getLubimyczytacId(), v -> e.setLubimyczytacId(nullIfBlank(v)), () -> e.getLubimyczytacId(), replaceMode, userEdit);
        handleFieldUpdate(e.getLubimyczytacRatingLocked(), clear.isLubimyczytacRating(), m.getLubimyczytacRating(), v -> e.setLubimyczytacRating(v), () -> e.getLubimyczytacRating(), replaceMode, userEdit);
        handleFieldUpdate(e.getRanobedbIdLocked(), clear.isRanobedbId(), m.getRanobedbId(), v -> e.setRanobedbId(nullIfBlank(v)), e::getRanobedbId, replaceMode, userEdit);
        handleFieldUpdate(e.getRanobedbRatingLocked(), clear.isRanobedbRating(), m.getRanobedbRating(), e::setRanobedbRating, e::getRanobedbRating, replaceMode, userEdit);
        handleFieldUpdate(e.getAudibleIdLocked(), clear.isAudibleId(), m.getAudibleId(), v -> e.setAudibleId(nullIfBlank(v)), e::getAudibleId, replaceMode, userEdit);
        handleFieldUpdate(e.getAudibleRatingLocked(), clear.isAudibleRating(), m.getAudibleRating(), e::setAudibleRating, e::getAudibleRating, replaceMode, userEdit);
        handleFieldUpdate(e.getAudibleReviewCountLocked(), clear.isAudibleReviewCount(), m.getAudibleReviewCount(), e::setAudibleReviewCount, e::getAudibleReviewCount, replaceMode, userEdit);
        handleFieldUpdate(e.getApplebooksIdLocked(), clear.isApplebooksId(), m.getApplebooksId(), v -> e.setApplebooksId(nullIfBlank(v)), e::getApplebooksId, replaceMode, userEdit);
        handleFieldUpdate(e.getApplebooksRatingLocked(), clear.isApplebooksRating(), m.getApplebooksRating(), e::setApplebooksRating, e::getApplebooksRating, replaceMode, userEdit);
        handleFieldUpdate(e.getApplebooksReviewCountLocked(), clear.isApplebooksReviewCount(), m.getApplebooksReviewCount(), e::setApplebooksReviewCount, e::getApplebooksReviewCount, replaceMode, userEdit);
        handleFieldUpdate(e.getDoubanIdLocked(), clear.isDoubanId(), m.getDoubanId(), v -> e.setDoubanId(nullIfBlank(v)), e::getDoubanId, replaceMode, userEdit);
        handleFieldUpdate(e.getDoubanRatingLocked(), clear.isDoubanRating(), m.getDoubanRating(), e::setDoubanRating, e::getDoubanRating, replaceMode, userEdit);
        handleFieldUpdate(e.getDoubanReviewCountLocked(), clear.isDoubanReviewCount(), m.getDoubanReviewCount(), e::setDoubanReviewCount, e::getDoubanReviewCount, replaceMode, userEdit);
        handleFieldUpdate(e.getAgeRatingLocked(), clear.isAgeRating(), m.getAgeRating(), e::setAgeRating, e::getAgeRating, replaceMode, userEdit);
        handleFieldUpdate(e.getContentRatingLocked(), clear.isContentRating(), m.getContentRating(), v -> e.setContentRating(nullIfBlank(v)), e::getContentRating, replaceMode, userEdit);
    }

    private <T> void handleFieldUpdate(Boolean locked, boolean shouldClear, T newValue, Consumer<T> setter, Supplier<T> getter, MetadataReplaceMode mode) {
        handleFieldUpdate(locked, shouldClear, newValue, setter, getter, mode, false);
    }

    private <T> void handleFieldUpdate(Boolean locked, boolean shouldClear, T newValue, Consumer<T> setter, Supplier<T> getter, MetadataReplaceMode mode, boolean userEdit) {
        if (!userEdit && Boolean.TRUE.equals(locked)) return;
        if (shouldClear) {
            setter.accept(null);
            return;
        }
        if (mode == null) {
            if (newValue != null) setter.accept(newValue);
            return;
        }
        switch (mode) {
            case REPLACE_ALL -> setter.accept(newValue);
            case REPLACE_MISSING -> {
                if (isValueMissing(getter.get())) setter.accept(newValue);
            }
            case REPLACE_WHEN_PROVIDED -> {
                if (!isValueMissing(newValue)) setter.accept(newValue);
            }
        }
    }

    private <T> boolean isValueMissing(T value) {
        if (value == null) return true;
        if (value instanceof String) return !StringUtils.hasText((String) value);
        return false;
    }

    private void updateAuthorsIfNeeded(BookMetadata m, BookMetadataEntity e, MetadataClearFlags clear, boolean merge, MetadataReplaceMode replaceMode, boolean userEdit) {
        if (!userEdit && Boolean.TRUE.equals(e.getAuthorsLocked())) return;

        // Get or initialize authors collection
        List<AuthorEntity> authors = e.getAuthors();
        if (authors == null) {
            authors = new ArrayList<>();
            e.setAuthors(authors);
        }

        if (clear.isAuthors()) {
            authors.clear();
            return;
        }

        List<String> authorNames = Optional.ofNullable(m.getAuthors()).orElse(Collections.emptyList());
        if (authorNames.isEmpty()) {
            if (replaceMode == MetadataReplaceMode.REPLACE_ALL) authors.clear();
            return;
        }

        List<AuthorEntity> newAuthors = authorNames.stream()
                .filter(name -> isPersistableAuthorName(name, e.getBookId()))
                .map(name -> authorRepository.findByName(name)
                        .orElseGet(() -> authorRepository.save(AuthorEntity.builder().name(name).build())))
                .toList();

        if (newAuthors.isEmpty()) return;

        if (replaceMode == MetadataReplaceMode.REPLACE_ALL || replaceMode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED) {
            if (!merge) e.getAuthors().clear();
            for (AuthorEntity author : newAuthors) {
                if (!e.getAuthors().contains(author)) {
                    e.getAuthors().add(author);
                }
            }
            e.updateSearchText();
        } else if (replaceMode == MetadataReplaceMode.REPLACE_MISSING && authors.isEmpty()) {
            authors.addAll(newAuthors);
            e.updateSearchText();
        } else if (replaceMode == null) {
            if (!merge) e.getAuthors().clear();
            for (AuthorEntity author : newAuthors) {
                if (!e.getAuthors().contains(author)) {
                    e.getAuthors().add(author);
                }
            }
            e.updateSearchText();
        }
    }

    private boolean isPersistableAuthorName(String name, Long bookId) {
        if (name == null || name.isBlank()) return false;

        int length = name.codePointCount(0, name.length());
        if (length > MAX_AUTHOR_NAME_LENGTH) {
            log.warn("Skipping author name with {} characters for book ID {} (maximum {})",
                    length, bookId, MAX_AUTHOR_NAME_LENGTH);
            return false;
        }

        return true;
    }

    private void updateCategoriesIfNeeded(BookMetadata m, BookMetadataEntity e, MetadataClearFlags clear, boolean merge, MetadataReplaceMode replaceMode, boolean userEdit) {
        if (!userEdit && Boolean.TRUE.equals(e.getCategoriesLocked())) return;

        e.setCategories(Optional.ofNullable(e.getCategories()).orElseGet(HashSet::new));

        if (clear.isCategories()) {
            e.getCategories().clear();
            return;
        }

        Set<String> categoryNames = Optional.ofNullable(m.getCategories()).orElse(Collections.emptySet());
        if (categoryNames.isEmpty()) {
            if (replaceMode == MetadataReplaceMode.REPLACE_ALL) e.getCategories().clear();
            return;
        }

        Set<CategoryEntity> newCategories = categoryNames.stream()
                .filter(name -> name != null && !name.isBlank())
                .map(name -> categoryRepository.findByName(name)
                        .orElseGet(() -> categoryRepository.save(CategoryEntity.builder().name(name).build())))
                .collect(Collectors.toSet());

        if (newCategories.isEmpty()) return;

        if (replaceMode == MetadataReplaceMode.REPLACE_ALL || replaceMode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED) {
            if (!merge) e.getCategories().clear();
            e.getCategories().addAll(newCategories);
        } else if (replaceMode == MetadataReplaceMode.REPLACE_MISSING && e.getCategories().isEmpty()) {
            e.getCategories().addAll(newCategories);
        } else if (replaceMode == null) {
            if (!merge) e.getCategories().clear();
            e.getCategories().addAll(newCategories);
        }
    }

    private void updateMoodsIfNeeded(BookMetadata m, BookMetadataEntity e, MetadataClearFlags clear, boolean merge, MetadataReplaceMode replaceMode, boolean userEdit) {
        if (!userEdit && Boolean.TRUE.equals(e.getMoodsLocked())) return;

        e.setMoods(Optional.ofNullable(e.getMoods()).orElseGet(HashSet::new));

        if (clear.isMoods()) {
            e.getMoods().clear();
            return;
        }

        Set<String> moodNames = Optional.ofNullable(m.getMoods()).orElse(Collections.emptySet());
        if (moodNames.isEmpty()) {
            if (replaceMode == MetadataReplaceMode.REPLACE_ALL) e.getMoods().clear();
            return;
        }

        Set<MoodEntity> newMoods = moodNames.stream()
                .filter(name -> name != null && !name.isBlank())
                .map(name -> moodRepository.findByName(name)
                        .orElseGet(() -> moodRepository.save(MoodEntity.builder().name(name).build())))
                .collect(Collectors.toSet());

        if (newMoods.isEmpty()) return;

        if (replaceMode == MetadataReplaceMode.REPLACE_ALL || replaceMode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED) {
            if (!merge) e.getMoods().clear();
            e.getMoods().addAll(newMoods);
        } else if (replaceMode == MetadataReplaceMode.REPLACE_MISSING && e.getMoods().isEmpty()) {
            e.getMoods().addAll(newMoods);
        } else if (replaceMode == null) {
            if (!merge) e.getMoods().clear();
            e.getMoods().addAll(newMoods);
        }
    }

    private void updateTagsIfNeeded(BookMetadata m, BookMetadataEntity e, MetadataClearFlags clear, boolean merge, MetadataReplaceMode replaceMode, boolean userEdit) {
        if (!userEdit && Boolean.TRUE.equals(e.getTagsLocked())) return;

        e.setTags(Optional.ofNullable(e.getTags()).orElseGet(HashSet::new));

        if (clear.isTags()) {
            e.getTags().clear();
            return;
        }

        Set<String> tagNames = Optional.ofNullable(m.getTags()).orElse(Collections.emptySet());
        if (tagNames.isEmpty()) {
            if (replaceMode == MetadataReplaceMode.REPLACE_ALL) e.getTags().clear();
            return;
        }

        Set<TagEntity> newTags = tagNames.stream()
                .filter(name -> name != null && !name.isBlank())
                .map(name -> tagRepository.findByName(name)
                        .orElseGet(() -> tagRepository.save(TagEntity.builder().name(name).build())))
                .collect(Collectors.toSet());

        if (newTags.isEmpty()) return;

        if (replaceMode == MetadataReplaceMode.REPLACE_ALL || replaceMode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED) {
            if (!merge) e.getTags().clear();
            e.getTags().addAll(newTags);
        } else if (replaceMode == MetadataReplaceMode.REPLACE_MISSING && e.getTags().isEmpty()) {
            e.getTags().addAll(newTags);
        } else if (replaceMode == null) {
            if (!merge) e.getTags().clear();
            e.getTags().addAll(newTags);
        }
    }

    private void updateAudiobookMetadataIfNeeded(BookEntity bookEntity, BookMetadata m, BookMetadataEntity e, MetadataClearFlags clear, MetadataReplaceMode replaceMode, boolean userEdit) {
        if (clear == null) {
            clear = new MetadataClearFlags();
        }
        handleFieldUpdate(e.getNarratorLocked(), clear.isNarrator(), m.getNarrator(), v -> e.setNarrator(nullIfBlank(v)), e::getNarrator, replaceMode, userEdit);
        handleFieldUpdate(e.getAbridgedLocked(), clear.isAbridged(), m.getAbridged(), e::setAbridged, e::getAbridged, replaceMode, userEdit);
    }

    private void updateComicMetadataIfNeeded(BookMetadata m, BookMetadataEntity e, MetadataReplaceMode replaceMode, boolean userEdit) {
        ComicMetadata comicDto = m.getComicMetadata();
        if (comicDto == null) {
            return;
        }

        ComicMetadataEntity comic = e.getComicMetadata();
        if (comic == null) {
            if (!hasComicData(comicDto) && !(userEdit && hasComicLocks(comicDto))) {
                return;
            }
            comic = ComicMetadataEntity.builder()
                    .bookId(e.getBookId())
                    .build();
            e.setComicMetadata(comic);
        }

        ComicMetadataEntity c = comic;

        // Update basic fields
        handleFieldUpdate(c.getIssueNumberLocked(), false, comicDto.getIssueNumber(), v -> c.setIssueNumber(nullIfBlank(v)), c::getIssueNumber, replaceMode, userEdit);
        handleFieldUpdate(c.getVolumeNameLocked(), false, comicDto.getVolumeName(), v -> c.setVolumeName(nullIfBlank(v)), c::getVolumeName, replaceMode, userEdit);
        handleFieldUpdate(c.getVolumeNumberLocked(), false, comicDto.getVolumeNumber(), c::setVolumeNumber, c::getVolumeNumber, replaceMode, userEdit);
        handleFieldUpdate(c.getStoryArcLocked(), false, comicDto.getStoryArc(), v -> c.setStoryArc(nullIfBlank(v)), c::getStoryArc, replaceMode, userEdit);
        handleFieldUpdate(c.getStoryArcNumberLocked(), false, comicDto.getStoryArcNumber(), c::setStoryArcNumber, c::getStoryArcNumber, replaceMode, userEdit);
        handleFieldUpdate(c.getAlternateSeriesLocked(), false, comicDto.getAlternateSeries(), v -> c.setAlternateSeries(nullIfBlank(v)), c::getAlternateSeries, replaceMode, userEdit);
        handleFieldUpdate(c.getAlternateIssueLocked(), false, comicDto.getAlternateIssue(), v -> c.setAlternateIssue(nullIfBlank(v)), c::getAlternateIssue, replaceMode, userEdit);
        handleFieldUpdate(c.getImprintLocked(), false, comicDto.getImprint(), v -> c.setImprint(nullIfBlank(v)), c::getImprint, replaceMode, userEdit);
        handleFieldUpdate(c.getFormatLocked(), false, comicDto.getFormat(), v -> c.setFormat(nullIfBlank(v)), c::getFormat, replaceMode, userEdit);
        handleFieldUpdate(c.getBlackAndWhiteLocked(), false, comicDto.getBlackAndWhite(), c::setBlackAndWhite, c::getBlackAndWhite, replaceMode, userEdit);
        handleFieldUpdate(c.getMangaLocked(), false, comicDto.getManga(), c::setManga, c::getManga, replaceMode, userEdit);
        handleFieldUpdate(c.getReadingDirectionLocked(), false, comicDto.getReadingDirection(), v -> c.setReadingDirection(nullIfBlank(v)), c::getReadingDirection, replaceMode, userEdit);
        handleFieldUpdate(c.getWebLinkLocked(), false, comicDto.getWebLink(), v -> c.setWebLink(nullIfBlank(v)), c::getWebLink, replaceMode, userEdit);
        handleFieldUpdate(c.getNotesLocked(), false, comicDto.getNotes(), v -> c.setNotes(nullIfBlank(v)), c::getNotes, replaceMode, userEdit);

        // Update relationships if not locked
        if (userEdit || !Boolean.TRUE.equals(c.getCharactersLocked())) {
            updateComicCharacters(c, comicDto.getCharacters(), replaceMode);
        }
        if (userEdit || !Boolean.TRUE.equals(c.getTeamsLocked())) {
            updateComicTeams(c, comicDto.getTeams(), replaceMode);
        }
        if (userEdit || !Boolean.TRUE.equals(c.getLocationsLocked())) {
            updateComicLocations(c, comicDto.getLocations(), replaceMode);
        }
        updateComicCreatorsPerRole(c, comicDto, replaceMode, userEdit);

        // Update locks if provided
        if (userEdit) {
            if (comicDto.getIssueNumberLocked() != null) c.setIssueNumberLocked(comicDto.getIssueNumberLocked());
            if (comicDto.getVolumeNameLocked() != null) c.setVolumeNameLocked(comicDto.getVolumeNameLocked());
            if (comicDto.getVolumeNumberLocked() != null) c.setVolumeNumberLocked(comicDto.getVolumeNumberLocked());
            if (comicDto.getStoryArcLocked() != null) c.setStoryArcLocked(comicDto.getStoryArcLocked());
            if (comicDto.getStoryArcNumberLocked() != null) c.setStoryArcNumberLocked(comicDto.getStoryArcNumberLocked());
            if (comicDto.getAlternateSeriesLocked() != null) c.setAlternateSeriesLocked(comicDto.getAlternateSeriesLocked());
            if (comicDto.getAlternateIssueLocked() != null) c.setAlternateIssueLocked(comicDto.getAlternateIssueLocked());
            if (comicDto.getImprintLocked() != null) c.setImprintLocked(comicDto.getImprintLocked());
            if (comicDto.getFormatLocked() != null) c.setFormatLocked(comicDto.getFormatLocked());
            if (comicDto.getBlackAndWhiteLocked() != null) c.setBlackAndWhiteLocked(comicDto.getBlackAndWhiteLocked());
            if (comicDto.getMangaLocked() != null) c.setMangaLocked(comicDto.getMangaLocked());
            if (comicDto.getReadingDirectionLocked() != null) c.setReadingDirectionLocked(comicDto.getReadingDirectionLocked());
            if (comicDto.getWebLinkLocked() != null) c.setWebLinkLocked(comicDto.getWebLinkLocked());
            if (comicDto.getNotesLocked() != null) c.setNotesLocked(comicDto.getNotesLocked());
            if (comicDto.getCreatorsLocked() != null) c.setCreatorsLocked(comicDto.getCreatorsLocked());
            if (comicDto.getPencillersLocked() != null) c.setPencillersLocked(comicDto.getPencillersLocked());
            if (comicDto.getInkersLocked() != null) c.setInkersLocked(comicDto.getInkersLocked());
            if (comicDto.getColoristsLocked() != null) c.setColoristsLocked(comicDto.getColoristsLocked());
            if (comicDto.getLetterersLocked() != null) c.setLetterersLocked(comicDto.getLetterersLocked());
            if (comicDto.getCoverArtistsLocked() != null) c.setCoverArtistsLocked(comicDto.getCoverArtistsLocked());
            if (comicDto.getEditorsLocked() != null) c.setEditorsLocked(comicDto.getEditorsLocked());
            if (comicDto.getCharactersLocked() != null) c.setCharactersLocked(comicDto.getCharactersLocked());
            if (comicDto.getTeamsLocked() != null) c.setTeamsLocked(comicDto.getTeamsLocked());
            if (comicDto.getLocationsLocked() != null) c.setLocationsLocked(comicDto.getLocationsLocked());
        }

        e.setComicMetadata(comicMetadataRepository.save(c));

        comicCharacterRepository.deleteOrphaned();
        comicTeamRepository.deleteOrphaned();
        comicLocationRepository.deleteOrphaned();
        comicCreatorRepository.deleteOrphaned();
    }

    private boolean hasComicData(ComicMetadata dto) {
        return StringUtils.hasText(dto.getIssueNumber())
                || StringUtils.hasText(dto.getVolumeName())
                || dto.getVolumeNumber() != null
                || StringUtils.hasText(dto.getStoryArc())
                || dto.getStoryArcNumber() != null
                || StringUtils.hasText(dto.getAlternateSeries())
                || StringUtils.hasText(dto.getAlternateIssue())
                || StringUtils.hasText(dto.getImprint())
                || StringUtils.hasText(dto.getFormat())
                || dto.getBlackAndWhite() != null
                || dto.getManga() != null
                || StringUtils.hasText(dto.getReadingDirection())
                || StringUtils.hasText(dto.getWebLink())
                || StringUtils.hasText(dto.getNotes())
                || (dto.getCharacters() != null && !dto.getCharacters().isEmpty())
                || (dto.getTeams() != null && !dto.getTeams().isEmpty())
                || (dto.getLocations() != null && !dto.getLocations().isEmpty())
                || (dto.getPencillers() != null && !dto.getPencillers().isEmpty())
                || (dto.getInkers() != null && !dto.getInkers().isEmpty())
                || (dto.getColorists() != null && !dto.getColorists().isEmpty())
                || (dto.getLetterers() != null && !dto.getLetterers().isEmpty())
                || (dto.getCoverArtists() != null && !dto.getCoverArtists().isEmpty())
                || (dto.getEditors() != null && !dto.getEditors().isEmpty());
    }

    private boolean hasComicLocks(ComicMetadata dto) {
        return Boolean.TRUE.equals(dto.getIssueNumberLocked())
                || Boolean.TRUE.equals(dto.getVolumeNameLocked())
                || Boolean.TRUE.equals(dto.getVolumeNumberLocked())
                || Boolean.TRUE.equals(dto.getStoryArcLocked())
                || Boolean.TRUE.equals(dto.getStoryArcNumberLocked())
                || Boolean.TRUE.equals(dto.getAlternateSeriesLocked())
                || Boolean.TRUE.equals(dto.getAlternateIssueLocked())
                || Boolean.TRUE.equals(dto.getImprintLocked())
                || Boolean.TRUE.equals(dto.getFormatLocked())
                || Boolean.TRUE.equals(dto.getBlackAndWhiteLocked())
                || Boolean.TRUE.equals(dto.getMangaLocked())
                || Boolean.TRUE.equals(dto.getReadingDirectionLocked())
                || Boolean.TRUE.equals(dto.getWebLinkLocked())
                || Boolean.TRUE.equals(dto.getNotesLocked())
                || Boolean.TRUE.equals(dto.getCreatorsLocked())
                || Boolean.TRUE.equals(dto.getPencillersLocked())
                || Boolean.TRUE.equals(dto.getInkersLocked())
                || Boolean.TRUE.equals(dto.getColoristsLocked())
                || Boolean.TRUE.equals(dto.getLetterersLocked())
                || Boolean.TRUE.equals(dto.getCoverArtistsLocked())
                || Boolean.TRUE.equals(dto.getEditorsLocked())
                || Boolean.TRUE.equals(dto.getCharactersLocked())
                || Boolean.TRUE.equals(dto.getTeamsLocked())
                || Boolean.TRUE.equals(dto.getLocationsLocked());
    }

    private void updateComicCharacters(ComicMetadataEntity c, Set<String> characters, MetadataReplaceMode mode) {
        if (characters == null || characters.isEmpty()) {
            if (mode == MetadataReplaceMode.REPLACE_ALL) {
                c.getCharacters().clear();
            }
            return;
        }
        if (c.getCharacters() == null) {
            c.setCharacters(new HashSet<>());
        }
        if (mode == MetadataReplaceMode.REPLACE_ALL || mode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED) {
            c.getCharacters().clear();
        }
        if (mode == MetadataReplaceMode.REPLACE_MISSING && !c.getCharacters().isEmpty()) {
            return;
        }
        characters.stream()
                .map(name -> comicCharacterRepository.findByName(name)
                        .orElseGet(() -> comicCharacterRepository.save(ComicCharacterEntity.builder().name(name).build())))
                .forEach(entity -> c.getCharacters().add(entity));
    }

    private void updateComicTeams(ComicMetadataEntity c, Set<String> teams, MetadataReplaceMode mode) {
        if (teams == null || teams.isEmpty()) {
            if (mode == MetadataReplaceMode.REPLACE_ALL) {
                c.getTeams().clear();
            }
            return;
        }
        if (c.getTeams() == null) {
            c.setTeams(new HashSet<>());
        }
        if (mode == MetadataReplaceMode.REPLACE_ALL || mode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED) {
            c.getTeams().clear();
        }
        if (mode == MetadataReplaceMode.REPLACE_MISSING && !c.getTeams().isEmpty()) {
            return;
        }
        teams.stream()
                .map(name -> comicTeamRepository.findByName(name)
                        .orElseGet(() -> comicTeamRepository.save(ComicTeamEntity.builder().name(name).build())))
                .forEach(entity -> c.getTeams().add(entity));
    }

    private void updateComicLocations(ComicMetadataEntity c, Set<String> locations, MetadataReplaceMode mode) {
        if (locations == null || locations.isEmpty()) {
            if (mode == MetadataReplaceMode.REPLACE_ALL) {
                c.getLocations().clear();
            }
            return;
        }
        if (c.getLocations() == null) {
            c.setLocations(new HashSet<>());
        }
        if (mode == MetadataReplaceMode.REPLACE_ALL || mode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED) {
            c.getLocations().clear();
        }
        if (mode == MetadataReplaceMode.REPLACE_MISSING && !c.getLocations().isEmpty()) {
            return;
        }
        locations.stream()
                .map(name -> comicLocationRepository.findByName(name)
                        .orElseGet(() -> comicLocationRepository.save(ComicLocationEntity.builder().name(name).build())))
                .forEach(entity -> c.getLocations().add(entity));
    }

    private void updateComicCreatorsPerRole(ComicMetadataEntity c, ComicMetadata dto, MetadataReplaceMode mode, boolean userEdit) {
        if (c.getCreatorMappings() == null) {
            c.setCreatorMappings(new HashSet<>());
        }

        updateCreatorRole(c, dto.getPencillers(), ComicCreatorRole.PENCILLER, c.getPencillersLocked(), mode, userEdit);
        updateCreatorRole(c, dto.getInkers(), ComicCreatorRole.INKER, c.getInkersLocked(), mode, userEdit);
        updateCreatorRole(c, dto.getColorists(), ComicCreatorRole.COLORIST, c.getColoristsLocked(), mode, userEdit);
        updateCreatorRole(c, dto.getLetterers(), ComicCreatorRole.LETTERER, c.getLetterersLocked(), mode, userEdit);
        updateCreatorRole(c, dto.getCoverArtists(), ComicCreatorRole.COVER_ARTIST, c.getCoverArtistsLocked(), mode, userEdit);
        updateCreatorRole(c, dto.getEditors(), ComicCreatorRole.EDITOR, c.getEditorsLocked(), mode, userEdit);
    }

    private void updateCreatorRole(ComicMetadataEntity c, Set<String> names, ComicCreatorRole role, Boolean locked, MetadataReplaceMode mode, boolean userEdit) {
        if (!userEdit && Boolean.TRUE.equals(locked)) return;

        boolean hasNewNames = names != null && !names.isEmpty();
        Set<ComicCreatorMappingEntity> existingForRole = c.getCreatorMappings().stream()
                .filter(m -> m.getRole() == role)
                .collect(Collectors.toSet());

        if (!hasNewNames) {
            if (mode == MetadataReplaceMode.REPLACE_ALL) {
                c.getCreatorMappings().removeAll(existingForRole);
            }
            return;
        }

        if (mode == MetadataReplaceMode.REPLACE_MISSING && !existingForRole.isEmpty()) {
            return;
        }

        if (mode == MetadataReplaceMode.REPLACE_ALL || mode == MetadataReplaceMode.REPLACE_WHEN_PROVIDED || mode == null) {
            c.getCreatorMappings().removeAll(existingForRole);
        }

        addCreatorsWithRole(c, names, role);
    }

    private void addCreatorsWithRole(ComicMetadataEntity comic, Set<String> names, ComicCreatorRole role) {
        if (names == null || names.isEmpty()) {
            return;
        }
        for (String name : names) {
            ComicCreatorEntity creator = comicCreatorRepository.findByName(name)
                    .orElseGet(() -> comicCreatorRepository.save(ComicCreatorEntity.builder().name(name).build()));

            ComicCreatorMappingEntity mapping = ComicCreatorMappingEntity.builder()
                    .comicMetadata(comic)
                    .creator(creator)
                    .role(role)
                    .build();
            comic.getCreatorMappings().add(mapping);
        }
    }

    private boolean updateThumbnail(long bookId, BookEntity bookEntity, BookMetadata m, BookFileType bookType) {
        try {
            if (bookType == BookFileType.AUDIOBOOK) {
                fileService.createAudiobookThumbnailFromUrl(bookId, m.getThumbnailUrl());
                bookEntity.getMetadata().setAudiobookCoverUpdatedOn(Instant.now());
            } else {
                fileService.createThumbnailFromUrl(bookId, m.getThumbnailUrl());
                bookEntity.getMetadata().setCoverUpdatedOn(Instant.now());
            }
            bookEntity.setBookCoverHash(BookCoverUtils.generateCoverHash());
            return true;
        } catch (Exception ex) {
            log.warn("Failed to download cover for book {}: {}", bookId, ex.getMessage());
            return false;
        }
    }

    private void updateLocks(BookMetadata m, BookMetadataEntity e) {
        List<Pair<Boolean, Consumer<Boolean>>> lockMappings = List.of(
                Pair.of(m.getTitleLocked(), e::setTitleLocked),
                Pair.of(m.getSubtitleLocked(), e::setSubtitleLocked),
                Pair.of(m.getPublisherLocked(), e::setPublisherLocked),
                Pair.of(m.getPublishedDateLocked(), e::setPublishedDateLocked),
                Pair.of(m.getDescriptionLocked(), e::setDescriptionLocked),
                Pair.of(m.getSeriesNameLocked(), e::setSeriesNameLocked),
                Pair.of(m.getSeriesNumberLocked(), e::setSeriesNumberLocked),
                Pair.of(m.getSeriesTotalLocked(), e::setSeriesTotalLocked),
                Pair.of(m.getIsbn13Locked(), e::setIsbn13Locked),
                Pair.of(m.getIsbn10Locked(), e::setIsbn10Locked),
                Pair.of(m.getOpenlibraryIdLocked(), e::setOpenlibraryIdLocked),
                Pair.of(m.getAsinLocked(), e::setAsinLocked),
                Pair.of(m.getGoodreadsIdLocked(), e::setGoodreadsIdLocked),
                Pair.of(m.getComicvineIdLocked(), e::setComicvineIdLocked),
                Pair.of(m.getHardcoverIdLocked(), e::setHardcoverIdLocked),
                Pair.of(m.getHardcoverBookIdLocked(), e::setHardcoverBookIdLocked),
                Pair.of(m.getLubimyczytacIdLocked(), e::setLubimyczytacIdLocked),
                Pair.of(m.getLubimyczytacRatingLocked(), e::setLubimyczytacRatingLocked),
                Pair.of(m.getGoogleIdLocked(), e::setGoogleIdLocked),
                Pair.of(m.getPageCountLocked(), e::setPageCountLocked),
                Pair.of(m.getLanguageLocked(), e::setLanguageLocked),
                Pair.of(m.getAmazonRatingLocked(), e::setAmazonRatingLocked),
                Pair.of(m.getAmazonReviewCountLocked(), e::setAmazonReviewCountLocked),
                Pair.of(m.getGoodreadsRatingLocked(), e::setGoodreadsRatingLocked),
                Pair.of(m.getGoodreadsReviewCountLocked(), e::setGoodreadsReviewCountLocked),
                Pair.of(m.getHardcoverRatingLocked(), e::setHardcoverRatingLocked),
                Pair.of(m.getHardcoverReviewCountLocked(), e::setHardcoverReviewCountLocked),
                Pair.of(m.getRanobedbIdLocked(), e::setRanobedbIdLocked),
                Pair.of(m.getRanobedbRatingLocked(), e::setRanobedbRatingLocked),
                Pair.of(m.getAudibleIdLocked(), e::setAudibleIdLocked),
                Pair.of(m.getAudibleRatingLocked(), e::setAudibleRatingLocked),
                Pair.of(m.getAudibleReviewCountLocked(), e::setAudibleReviewCountLocked),
                Pair.of(m.getApplebooksIdLocked(), e::setApplebooksIdLocked),
                Pair.of(m.getApplebooksRatingLocked(), e::setApplebooksRatingLocked),
                Pair.of(m.getApplebooksReviewCountLocked(), e::setApplebooksReviewCountLocked),
                Pair.of(m.getDoubanIdLocked(), e::setDoubanIdLocked),
                Pair.of(m.getDoubanRatingLocked(), e::setDoubanRatingLocked),
                Pair.of(m.getDoubanReviewCountLocked(), e::setDoubanReviewCountLocked),
                Pair.of(m.getBabelioUrlLocked(), e::setBabelioUrlLocked),
                Pair.of(m.getCoverLocked(), e::setCoverLocked),
                Pair.of(m.getAudiobookCoverLocked(), e::setAudiobookCoverLocked),
                Pair.of(m.getAuthorsLocked(), e::setAuthorsLocked),
                Pair.of(m.getCategoriesLocked(), e::setCategoriesLocked),
                Pair.of(m.getMoodsLocked(), e::setMoodsLocked),
                Pair.of(m.getTagsLocked(), e::setTagsLocked),
                Pair.of(m.getReviewsLocked(), e::setReviewsLocked),
                Pair.of(m.getNarratorLocked(), e::setNarratorLocked),
                Pair.of(m.getAbridgedLocked(), e::setAbridgedLocked),
                Pair.of(m.getAgeRatingLocked(), e::setAgeRatingLocked),
                Pair.of(m.getContentRatingLocked(), e::setContentRatingLocked)
        );
        lockMappings.forEach(pair -> {
            if (pair.getLeft() != null) pair.getRight().accept(pair.getLeft());
        });
    }

    private String nullIfBlank(String value) {
        return StringUtils.hasText(value) ? value : null;
    }

    private String normalizeBackCoverUrl(String value) {
        URI uri;
        try {
            uri = URI.create(value.strip());
        } catch (IllegalArgumentException e) {
            throw ApiError.INVALID_INPUT.createException("Back cover URL is invalid");
        }
        String url = uri.toASCIIString();
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null || url.length() > 2048) {
            throw ApiError.INVALID_INPUT.createException("Back cover URL must be an HTTPS URL of at most 2048 characters");
        }
        return url;
    }

    private String normalizeBabelioUrl(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }

        String normalized = value.trim();
        URI uri;
        try {
            uri = URI.create(normalized);
        } catch (IllegalArgumentException e) {
            throw ApiError.INVALID_INPUT.createException("Babelio URL is invalid");
        }
        String host = uri.getHost();
        if (!"https".equalsIgnoreCase(uri.getScheme())
                || host == null
                || !(host.equalsIgnoreCase("babelio.com") || host.toLowerCase(Locale.ROOT).endsWith(".babelio.com"))
                || uri.getUserInfo() != null
                || uri.getPort() != -1
                || uri.getPath() == null
                || !uri.getPath().startsWith("/livres/")
                || uri.getPath().length() <= "/livres/".length()) {
            throw ApiError.INVALID_INPUT.createException("Babelio URL must point to a book page on babelio.com");
        }
        return uri.toASCIIString();
    }

    void updateFileNameIfConverted(BookFileEntity bookFile, Path originalPath) {
        if (Files.exists(originalPath)) {
            return;
        }
        String fileName = bookFile.getFileName();
        String baseName = fileName.contains(".") ? fileName.substring(0, fileName.lastIndexOf('.')) : fileName;
        String cbzFileName = baseName + ".cbz";
        Path cbzPath = originalPath.resolveSibling(cbzFileName);
        if (Files.exists(cbzPath)) {
            log.info("File converted from {} to {}, updating book file record", fileName, cbzFileName);
            bookFile.setFileName(cbzFileName);
        }
    }
}
