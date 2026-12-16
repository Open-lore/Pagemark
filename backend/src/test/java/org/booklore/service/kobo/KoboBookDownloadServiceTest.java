package org.booklore.service.book;

import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.http.HttpServletResponse;
import org.booklore.exception.APIException;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.settings.AppSettings;
import org.booklore.model.dto.settings.KoboSettings;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.UserPermission;
import org.booklore.repository.*;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.kobo.CbxConversionService;
import org.booklore.service.kobo.KepubConversionService;
import org.booklore.service.kobo.KoboBookDownloadService;
import org.booklore.service.kobo.KoboSpanMapService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletResponse;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class KoboBookDownloadServiceTest {

    @Mock private BookAccessService bookAccessService;

    @Mock private BookRepository bookRepository;

    @Mock private BookFileRepository bookFileRepository;

    @Mock private KepubConversionService kepubConversionService;

    @Mock private CbxConversionService cbxConversionService;

    @Mock private AppSettingService appSettingService;

    @Mock private KoboSpanMapService koboSpanMapService;

    @InjectMocks
    private KoboBookDownloadService koboBookDownloadService;

    @TempDir
    private Path tempDir;

    @Mock
    private HttpServletResponse response;

    @Mock
    private ServletOutputStream servletOutputStream;

    private MockedStatic<Files> mockFiles;

    @BeforeEach
    public void setup() throws Exception {
        mockFiles = mockStatic(Files.class);
    }

    @AfterEach
    void tearDown() {
        mockFiles.close();
    }

    @Test
    public void downloadBook_throwsWhenNoAccess() throws Exception {
        BookLoreUser user = getUser();
        BookEntity bookEntity = getSampleBook("example.epub");
        when(bookRepository.findByIdForKoboDownload(1L)).thenReturn(Optional.of(bookEntity));
        when(bookAccessService.isAccessible(any(), any())).thenReturn(false);

        assertThrows(
                APIException.class,
                () -> koboBookDownloadService.downloadBook(user, 1L, response)
        );
    }

    @Test
    public void downloadBook_includesContentDispositionAscii() throws Exception {
        String expected = "attachment; filename=\"example.kepub\"";

        BookLoreUser user = getUser();
        BookEntity bookEntity = getSampleBook("example.epub");
        when(bookAccessService.isAccessible(any(), any())).thenReturn(true);
        when(bookRepository.findByIdForKoboDownload(1L)).thenReturn(Optional.of(bookEntity));
        when(appSettingService.getAppSettings()).thenReturn(getAppSettings());
        when(kepubConversionService.convertEpubToKepub(any(), eq(tempDir.toFile()), anyBoolean()))
                .thenReturn(getFile("example.kepub", "example"));
        when(response.getOutputStream()).thenReturn(servletOutputStream);

        mockFiles.when(() -> Files.createTempDirectory("kobo-conversion")).thenReturn(tempDir);
        mockFiles.when(() -> Files.newInputStream(any())).thenReturn(new ByteArrayInputStream(new byte[]{}));
        mockFiles.when(() -> Files.exists(bookEntity.getFullFilePath())).thenReturn(true);
        mockFiles.when(() -> Files.isDirectory(bookEntity.getFullFilePath())).thenReturn(false);

        koboBookDownloadService.downloadBook(user, 1L, response);

        verify(response).setHeader("Content-Disposition", expected);
    }

    @Test
    public void downloadBook_includesContentDispositionUTF8() throws Exception {
        String expected = "attachment; filename=\"_xample.kepub\"; filename*=UTF-8''%C9%87xample.kepub";

        BookLoreUser user = getUser();
        BookEntity bookEntity = getSampleBook("ɇxample.epub");
        when(bookAccessService.isAccessible(any(), any())).thenReturn(true);
        when(bookRepository.findByIdForKoboDownload(1L)).thenReturn(Optional.of(bookEntity));
        when(appSettingService.getAppSettings()).thenReturn(getAppSettings());
        when(kepubConversionService.convertEpubToKepub(any(), eq(tempDir.toFile()), anyBoolean()))
                .thenReturn(getFile("ɇxample.kepub", "example"));
        when(response.getOutputStream()).thenReturn(servletOutputStream);

        mockFiles.when(() -> Files.createTempDirectory("kobo-conversion")).thenReturn(tempDir);
        mockFiles.when(() -> Files.newInputStream(any())).thenReturn(new ByteArrayInputStream(new byte[]{}));
        mockFiles.when(() -> Files.exists(bookEntity.getFullFilePath())).thenReturn(true);
        mockFiles.when(() -> Files.isDirectory(bookEntity.getFullFilePath())).thenReturn(false);

        koboBookDownloadService.downloadBook(user, 1L, response);

        verify(response).setHeader("Content-Disposition", expected);
    }

    private File getFile(String filename, String data) throws Exception {
        File file = tempDir.resolve(filename).toFile();

        var writer = new FileWriter(file);
        writer.write(data);
        writer.close();

        return file;
    }

    private AppSettings getAppSettings() {
        KoboSettings koboSettings = KoboSettings.builder()
                .build();

        return AppSettings.builder()
                .koboSettings(koboSettings)
                .build();
    }

    private BookLoreUser getUser() {
        return BookLoreUser.builder()
                .build();
    }

    private BookEntity getSampleBook(String filename) {
        LibraryPathEntity libraryPathEntity = LibraryPathEntity
                .builder()
                .path("/library")
                .build();

        BookFileEntity bookFileEntity = BookFileEntity.builder()
                .bookType(BookFileType.EPUB)
                .fileSizeKb(1000L)
                .fileName(filename)
                .fileSubPath("/subpath")
                .build();

        BookEntity bookEntity = BookEntity.builder()
                .bookFiles(Set.of(bookFileEntity))
                .libraryPath(libraryPathEntity)
                .build();

        // Ensure we've set the identity here.
        bookFileEntity.setBook(bookEntity);

        return bookEntity;
    }
}
