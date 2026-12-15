package org.booklore.service.book;

import jakarta.persistence.EntityManager;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.APIException;
import org.booklore.mapper.BookMapper;
import org.booklore.model.dto.*;
import org.booklore.model.dto.request.ReadProgressRequest;
import org.booklore.model.dto.response.BookDeletionResponse;
import org.booklore.model.dto.response.BookStatusUpdateResponse;
import org.booklore.model.entity.*;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.repository.*;
import org.booklore.service.audit.AuditService;
import org.booklore.service.metadata.sidecar.SidecarMetadataWriter;
import org.booklore.service.monitoring.MonitoringRegistrationService;
import org.booklore.service.progress.ReadingProgressService;
import org.booklore.util.FileService;
import org.booklore.util.FileUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.InOrder;
import org.booklore.service.metadata.ProviderLinkService;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import org.springframework.core.io.UrlResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookServiceTest {

    @Mock
    private BookRepository bookRepository;
    @Mock
    private PdfViewerPreferencesRepository pdfViewerPreferencesRepository;
    @Mock
    private EbookViewerPreferenceRepository ebookViewerPreferenceRepository;
    @Mock
    private CbxViewerPreferencesRepository cbxViewerPreferencesRepository;
    @Mock
    private NewPdfViewerPreferencesRepository newPdfViewerPreferencesRepository;
    @Mock
    private FileService fileService;
    @Mock
    private BookMapper bookMapper;
    @Mock
    private UserBookProgressRepository userBookProgressRepository;
    @Mock
    private AuthenticationService authenticationService;
    @Mock
    private BookQueryService bookQueryService;
    @Mock
    private ReadingProgressService readingProgressService;
    @Mock
    private BookDownloadService bookDownloadService;
    @Mock
    private MonitoringRegistrationService monitoringRegistrationService;
    @Mock
    private BookUpdateService bookUpdateService;
    @Mock
    private AuditService auditService;
    @Mock
    private SidecarMetadataWriter sidecarMetadataWriter;
    @Mock
    private EntityManager entityManager;
    @Mock
    private ProviderLinkService providerLinkService;

    @InjectMocks
    private BookService bookService;

    private BookLoreUser testUser;

    private Path epubPath;
    private Path pdfPath;
    @TempDir
    private Path tempDir;

    @BeforeEach
    void setUp() {
        BookLoreUser.UserPermissions perms = new BookLoreUser.UserPermissions();
        perms.setAdmin(true);
        testUser = BookLoreUser.builder()
                .id(1L)
                .permissions(perms)
                .assignedLibraries(List.of())
                .isDefaultPassword(false).build();

        epubPath = Path.of("/tmp/library/book.epub");
        pdfPath = Path.of("/tmp/library/book.pdf");
    }

    @Test
    void getBookDTOs_adminUser_returnsBooksWithProgress() {
        Book book = Book.builder().id(1L).primaryFile(BookFile.builder().bookType(BookFileType.PDF).build()).shelves(Set.of()).build();
        when(bookQueryService.getAllBooks(anyBoolean(), anyBoolean())).thenReturn(List.of(book));
        when(readingProgressService.fetchUserProgress(anyLong(), anySet())).thenReturn(Map.of(1L, new UserBookProgressEntity()));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);

        List<Book> result = bookService.getBookDTOs(true, false);

        assertEquals(1, result.size());
        verify(bookQueryService).getAllBooks(true, false);
    }

    @Test
    void getBook_existingBook_returnsBookWithProgress() {
        BookEntity entity = new BookEntity();
        entity.setId(3L);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBook(entity);
        primaryFile.setBookType(BookFileType.PDF);
        entity.setBookFiles(Set.of(primaryFile));
        LibraryPathEntity libPath = new LibraryPathEntity();
        libPath.setPath("/tmp/library");
        LibraryEntity library = new LibraryEntity();
        library.setLibraryPaths(List.of(libPath));
        entity.setLibrary(library);
        when(bookRepository.findByIdWithBookFiles(3L)).thenReturn(Optional.of(entity));
        when(userBookProgressRepository.findByUserIdAndBookId(anyLong(), eq(3L))).thenReturn(Optional.of(new UserBookProgressEntity()));
        Book mappedBook = Book.builder().id(3L).primaryFile(BookFile.builder().bookType(BookFileType.PDF).build()).metadata(BookMetadata.builder().build()).shelves(Set.of()).build();
        when(bookMapper.toBook(entity)).thenReturn(mappedBook);
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);
        Map<MetadataProvider, String> providerLinks = Map.of(MetadataProvider.GoodReads, "https://www.goodreads.com/book/show/123");
        when(providerLinkService.buildLinks(mappedBook.getMetadata())).thenReturn(providerLinks);

        try (MockedStatic<FileUtils> fileUtilsMock = mockStatic(FileUtils.class)) {
            fileUtilsMock.when(() -> FileUtils.getBookFullPath(entity)).thenReturn(pdfPath);
            Book result = bookService.getBook(3L, true);
            assertEquals(3L, result.getId());
            assertEquals(providerLinks, result.getMetadata().getProviderLinks());
            verify(bookRepository).findByIdWithBookFiles(3L);
        }
    }

    @Test
    void getBook_notFound_throwsException() {
        when(bookRepository.findByIdWithBookFiles(99L)).thenReturn(Optional.empty());
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);
        assertThrows(APIException.class, () -> bookService.getBook(99L, true));
    }

    @Test
    void getBookViewerSetting_epub_returnsEpubSettings() {
        BookEntity entity = new BookEntity();
        entity.setId(4L);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setId(1L);
        primaryFile.setBook(entity);
        primaryFile.setBookType(BookFileType.EPUB);
        entity.setBookFiles(Set.of(primaryFile));
        when(bookRepository.findByIdWithBookFiles(4L)).thenReturn(Optional.of(entity));
        EbookViewerPreferenceEntity epubPref = new EbookViewerPreferenceEntity();
        epubPref.setFontFamily("Arial");
        epubPref.setFontSize(16);
        epubPref.setGap(0.2f);
        epubPref.setHyphenate(true);
        epubPref.setIsDark(false);
        epubPref.setJustify(true);
        epubPref.setLineHeight(1.5f);
        epubPref.setMaxBlockSize(800);
        epubPref.setMaxColumnCount(2);
        epubPref.setMaxInlineSize(1200);
        epubPref.setTheme("light");
        when(ebookViewerPreferenceRepository.findByBookIdAndUserId(4L, testUser.getId())).thenReturn(Optional.of(epubPref));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);

        BookViewerSettings settings = bookService.getBookViewerSetting(4L, 1L);

        assertNotNull(settings.getEbookSettings());
        assertEquals("Arial", settings.getEbookSettings().getFontFamily());
        assertEquals(16, settings.getEbookSettings().getFontSize());
        assertEquals(0.2f, settings.getEbookSettings().getGap());
        assertTrue(settings.getEbookSettings().getHyphenate());
        assertFalse(settings.getEbookSettings().getIsDark());
        assertTrue(settings.getEbookSettings().getJustify());
        assertEquals(1.5f, settings.getEbookSettings().getLineHeight());
        assertEquals(800, settings.getEbookSettings().getMaxBlockSize());
        assertEquals(2, settings.getEbookSettings().getMaxColumnCount());
        assertEquals(1200, settings.getEbookSettings().getMaxInlineSize());
        assertEquals("light", settings.getEbookSettings().getTheme());
    }

    @Test
    void getBookViewerSetting_unsupportedType_throwsException() {
        BookEntity entity = new BookEntity();
        entity.setId(5L);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setId(1L);
        primaryFile.setBook(entity);
        primaryFile.setBookType(null);
        entity.setBookFiles(Set.of(primaryFile));
        when(bookRepository.findByIdWithBookFiles(5L)).thenReturn(Optional.of(entity));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);
        assertThrows(APIException.class, () -> bookService.getBookViewerSetting(5L, 1L));
    }

    @Test
    void updateBookViewerSetting_delegatesToUpdateService() {
        BookViewerSettings settings = BookViewerSettings.builder().build();
        bookService.updateBookViewerSetting(1L, settings);
        verify(bookUpdateService).updateBookViewerSetting(1L, settings);
    }

    @Test
    void updateReadProgress_delegatesToReadingProgressService() {
        ReadProgressRequest req = new ReadProgressRequest();
        bookService.updateReadProgress(req);
        verify(readingProgressService).updateReadProgress(req);
    }

    @Test
    void updateReadStatus_delegatesToUpdateService() {
        List<Long> ids = List.of(1L, 2L);
        List<BookStatusUpdateResponse> responses = List.of(new BookStatusUpdateResponse());
        when(bookUpdateService.updateReadStatus(ids, "READ")).thenReturn(responses);

        List<BookStatusUpdateResponse> result = bookService.updateReadStatus(ids, "READ");

        assertEquals(responses, result);
    }

    @Test
    void assignShelvesToBooks_delegatesToUpdateService() {
        Set<Long> bookIds = Set.of(1L);
        Set<Long> assign = Set.of(2L);
        Set<Long> unassign = Set.of(3L);
        List<Book> books = List.of(Book.builder().id(1L).build());
        when(bookUpdateService.assignShelvesToBooks(bookIds, assign, unassign)).thenReturn(books);

        List<Book> result = bookService.assignShelvesToBooks(bookIds, assign, unassign);

        assertEquals(books, result);
    }

    @Test
    void getBookThumbnail_fileExists_returnsUrlResource() throws Exception {
        when(fileService.getThumbnailFile(1L)).thenReturn("/tmp/cover.jpg");
        Path path = Paths.get("/tmp/cover.jpg");
        Files.createFile(path);
        try {
            Resource res = bookService.getBookThumbnail(1L);
            assertTrue(res instanceof UrlResource);
        } finally {
            Files.deleteIfExists(path);
        }
    }

    @Test
    void getBookThumbnail_fileMissing_returnsDefault() {
        when(fileService.getThumbnailFile(1L)).thenReturn("/tmp/nonexistent.jpg");
        Resource res = bookService.getBookThumbnail(1L);
    }

    @Test
    void getBookThumbnail_malformedPath_throwsRuntimeException() {
        when(fileService.getThumbnailFile(123L)).thenReturn("\0illegal:path");
        assertThrows(RuntimeException.class, () -> bookService.getBookThumbnail(123L));
    }

    @Test
    void getBookCover_fileExists_returnsUrlResource() throws Exception {
        when(fileService.getCoverFile(1L)).thenReturn("/tmp/cover2.jpg");
        Path path = Paths.get("/tmp/cover2.jpg");
        Files.createFile(path);
        try {
            Resource res = bookService.getBookCover(1L);
            assertTrue(res instanceof UrlResource);
        } finally {
            Files.deleteIfExists(path);
        }
    }

    @Test
    void getBookCover_fileMissing_returnsNull() {
        when(fileService.getCoverFile(1L)).thenReturn("/tmp/nonexistent2.jpg");
        Resource res = bookService.getBookCover(1L);
        assertNull(res);
    }

    @Test
    void getBookCover_malformedPath_throwsRuntimeException() {
        when(fileService.getCoverFile(123L)).thenReturn("\0illegal:path");
        assertThrows(RuntimeException.class, () -> bookService.getBookCover(123L));
    }

    @Test
    void downloadBook_delegatesToDownloadService() {
        ResponseEntity<StreamingResponseBody> response = ResponseEntity.ok(mock(StreamingResponseBody.class));
        when(bookDownloadService.downloadBook(1L)).thenReturn(response);

        ResponseEntity<StreamingResponseBody> result = bookService.downloadBook(1L);

        assertEquals(response, result);
    }

    @Test
    void getBookContent_returnsResource() throws Exception {
        BookEntity entity = new BookEntity();
        entity.setId(10L);
        when(bookRepository.findByIdWithBookFiles(10L)).thenReturn(Optional.of(entity));
        Path path = Paths.get("/tmp/bookcontent.txt");
        Files.write(path, "hello".getBytes());
        try (MockedStatic<FileUtils> fileUtilsMock = mockStatic(FileUtils.class)) {
            fileUtilsMock.when(() -> FileUtils.getBookFullPath(entity)).thenReturn(path);
            ResponseEntity<Resource> response = bookService.getBookContent(10L);
            assertEquals(HttpStatus.OK, response.getStatusCode());
            assertArrayEquals("hello".getBytes(), response.getBody().getInputStream().readAllBytes());
        } finally {
            Files.deleteIfExists(path);
        }
    }

    @Test
    void getBookContent_bookNotFound_throwsException() {
        when(bookRepository.findByIdWithBookFiles(404L)).thenReturn(Optional.empty());
        assertThrows(APIException.class, () -> bookService.getBookContent(404L));
    }

    @Test
    void getBookContent_fileNotFound_throwsException() {
        BookEntity entity = new BookEntity();
        entity.setId(12L);
        when(bookRepository.findByIdWithBookFiles(12L)).thenReturn(Optional.of(entity));
        try (MockedStatic<FileUtils> fileUtilsMock = mockStatic(FileUtils.class)) {
            fileUtilsMock.when(() -> FileUtils.getBookFullPath(entity)).thenReturn(Path.of("/tmp/nonexistentfile.txt"));
            assertThrows(APIException.class, () -> bookService.getBookContent(12L));
        }
    }

    @Test
    void deleteBooks_clearsEntityManager() throws Exception {
        BookEntity entity = new BookEntity();
        entity.setId(11L);
        LibraryEntity library = new LibraryEntity();
        library.setId(42L);
        LibraryPathEntity libPath = new LibraryPathEntity();
        libPath.setPath("/tmp");
        library.setLibraryPaths(List.of(libPath));
        entity.setLibrary(library);
        entity.setLibraryPath(libPath);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBook(entity);
        primaryFile.setFileSubPath("");
        primaryFile.setFileName("bookfile.txt");
        entity.setBookFiles(Set.of(primaryFile));

        Path filePath = Paths.get("/tmp/bookfile.txt");
        Files.createDirectories(filePath.getParent());
        Files.write(filePath, "abc".getBytes());

        doNothing().when(bookRepository).deleteAllInBatch(anyList());
        when(bookQueryService.findAllWithMetadataByIds(Set.of(11L))).thenReturn(List.of(entity));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);

        bookService.deleteBooks(Set.of(11L)).getBody();

        InOrder order = inOrder(entityManager, bookRepository);

        // The order of the calls is important - we MUST flush, then clear, and
        // only then can we delete.  If we change the order then we end up with errors.
        order.verify(entityManager).flush();
        order.verify(entityManager).clear();
        order.verify(bookRepository).deleteAllInBatch(anyList());

        order.verifyNoMoreInteractions();
    }

    @Test
    void deleteBooks_deletesFilesAndEntities() throws Exception {
        BookEntity entity = new BookEntity();
        entity.setId(11L);
        LibraryEntity library = new LibraryEntity();
        library.setId(42L);
        LibraryPathEntity libPath = new LibraryPathEntity();
        libPath.setPath("/tmp");
        library.setLibraryPaths(List.of(libPath));
        entity.setLibrary(library);
        entity.setLibraryPath(libPath);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBook(entity);
        primaryFile.setFileSubPath("");
        primaryFile.setFileName("bookfile.txt");
        entity.setBookFiles(Set.of(primaryFile));

        Path filePath = Paths.get("/tmp/bookfile.txt");
        Files.createDirectories(filePath.getParent());
        Files.write(filePath, "abc".getBytes());

        doNothing().when(bookRepository).deleteAllInBatch(anyList());
        when(bookQueryService.findAllWithMetadataByIds(Set.of(11L))).thenReturn(List.of(entity));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);

        BookDeletionResponse response = bookService.deleteBooks(Set.of(11L)).getBody();

        assertNotNull(response);
        assertTrue(response.getFailedFileDeletions().isEmpty());
        assertEquals(Set.of(11L), response.getDeleted());
        Files.deleteIfExists(filePath);
    }

    @Test
    void deleteBooks_deletesEmptyParentDirsAfterDeletingSidecars() throws Exception {
        Path libraryRoot = Files.createDirectory(tempDir.resolve("library"));
        Path bookDir = Files.createDirectories(libraryRoot.resolve("Author/Series"));
        Path filePath = Files.writeString(bookDir.resolve("Book.epub"), "book");
        Path metadataPath = Files.writeString(bookDir.resolve("Book.metadata.json"), "metadata");
        Path coverPath = Files.writeString(bookDir.resolve("Book.cover.jpg"), "cover");

        BookEntity entity = new BookEntity();
        entity.setId(11L);
        LibraryPathEntity libPath = new LibraryPathEntity();
        libPath.setPath(libraryRoot.toString());
        LibraryEntity library = new LibraryEntity();
        library.setId(42L);
        library.setLibraryPaths(List.of(libPath));
        entity.setLibrary(library);
        entity.setLibraryPath(libPath);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBook(entity);
        primaryFile.setFileSubPath("Author/Series");
        primaryFile.setFileName("Book.epub");
        entity.setBookFiles(Set.of(primaryFile));

        when(bookQueryService.findAllWithMetadataByIds(Set.of(11L))).thenReturn(List.of(entity));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);
        doNothing().when(bookRepository).deleteAllInBatch(anyList());
        doAnswer(invocation -> {
            Files.deleteIfExists(metadataPath);
            Files.deleteIfExists(coverPath);
            return null;
        }).when(sidecarMetadataWriter).deleteSidecarFiles(filePath);

        bookService.deleteBooks(Set.of(11L));

        assertFalse(Files.exists(bookDir));
        assertTrue(Files.exists(libraryRoot));
    }

    @Test
    void deleteBooks_preservesParentDirContainingUnrelatedFile() throws Exception {
        Path libraryRoot = Files.createDirectory(tempDir.resolve("library"));
        Path bookDir = Files.createDirectories(libraryRoot.resolve("Author/Series"));
        Path filePath = Files.writeString(bookDir.resolve("Book.epub"), "book");
        Path metadataPath = Files.writeString(bookDir.resolve("Book.metadata.json"), "metadata");
        Path coverPath = Files.writeString(bookDir.resolve("Book.cover.jpg"), "cover");
        Path unrelatedFile = Files.writeString(bookDir.resolve("notes.txt"), "keep");

        BookEntity entity = new BookEntity();
        entity.setId(11L);
        LibraryPathEntity libPath = new LibraryPathEntity();
        libPath.setPath(libraryRoot.toString());
        LibraryEntity library = new LibraryEntity();
        library.setId(42L);
        library.setLibraryPaths(List.of(libPath));
        entity.setLibrary(library);
        entity.setLibraryPath(libPath);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBook(entity);
        primaryFile.setFileSubPath("Author/Series");
        primaryFile.setFileName("Book.epub");
        entity.setBookFiles(Set.of(primaryFile));

        when(bookQueryService.findAllWithMetadataByIds(Set.of(11L))).thenReturn(List.of(entity));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);
        doNothing().when(bookRepository).deleteAllInBatch(anyList());
        doAnswer(invocation -> {
            Files.deleteIfExists(metadataPath);
            Files.deleteIfExists(coverPath);
            return null;
        }).when(sidecarMetadataWriter).deleteSidecarFiles(filePath);

        bookService.deleteBooks(Set.of(11L));

        assertFalse(Files.exists(filePath));
        assertFalse(Files.exists(metadataPath));
        assertFalse(Files.exists(coverPath));
        assertTrue(Files.exists(unrelatedFile));
        assertTrue(Files.isDirectory(bookDir));
    }

    @Test
    void deleteBooks_fileDoesNotExist_deletesEntityOnly() {
        BookEntity entity = new BookEntity();
        entity.setId(13L);
        LibraryEntity library = new LibraryEntity();
        library.setId(42L);
        LibraryPathEntity libPath = new LibraryPathEntity();
        libPath.setPath("/tmp");
        library.setLibraryPaths(List.of(libPath));
        entity.setLibrary(library);
        entity.setLibraryPath(libPath);
        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBook(entity);
        primaryFile.setFileSubPath("");
        primaryFile.setFileName("nonexistentfile.txt");
        entity.setBookFiles(Set.of(primaryFile));

        when(bookQueryService.findAllWithMetadataByIds(Set.of(13L))).thenReturn(List.of(entity));
        when(authenticationService.getAuthenticatedUser()).thenReturn(testUser);
        doNothing().when(bookRepository).deleteAllInBatch(anyList());

        BookDeletionResponse response = bookService.deleteBooks(Set.of(13L)).getBody();

        assertNotNull(response);
        assertTrue(response.getFailedFileDeletions().isEmpty());
        assertEquals(Set.of(13L), response.getDeleted());
    }

    @Test
    void deleteEmptyParentDirsUpToLibraryFolders_deletesEmptyDirs() throws Exception {
        Path root = Files.createTempDirectory("libroot");
        Path subdir = Files.createDirectory(root.resolve("subdir"));
        Path file = subdir.resolve(".DS_Store");
        Files.createFile(file);

        Set<Path> roots = Set.of(root);
        bookService.deleteEmptyParentDirsUpToLibraryFolders(subdir, roots);

        assertFalse(Files.exists(subdir));
        Files.deleteIfExists(root);
    }

    @Test
    void filterShelvesByUserId_returnsOwnShelvesAndPublicShelves() {
        Shelf ownShelf = Shelf.builder().id(1L).userId(1L).publicShelf(false).build();
        Shelf otherPrivateShelf = Shelf.builder().id(2L).userId(2L).publicShelf(false).build();
        Shelf otherPublicShelf = Shelf.builder().id(3L).userId(2L).publicShelf(true).build();
        Set<Shelf> shelves = Set.of(ownShelf, otherPrivateShelf, otherPublicShelf);

        Set<Shelf> result = bookService.filterShelvesByUserId(shelves, 1L);

        assertEquals(2, result.size());
        assertTrue(result.contains(ownShelf));
        assertTrue(result.contains(otherPublicShelf));
        assertFalse(result.contains(otherPrivateShelf));
    }

    @Test
    void filterShelvesByUserId_excludesPrivateShelvesFromOtherUsers() {
        Shelf otherPrivateShelf = Shelf.builder().id(2L).userId(2L).publicShelf(false).build();

        Set<Shelf> result = bookService.filterShelvesByUserId(Set.of(otherPrivateShelf), 1L);

        assertTrue(result.isEmpty());
    }

    @Test
    void filterShelvesByUserId_nullInput_returnsEmpty() {
        Set<Shelf> result = bookService.filterShelvesByUserId(null, 1L);
        assertTrue(result.isEmpty());
    }
    
}
