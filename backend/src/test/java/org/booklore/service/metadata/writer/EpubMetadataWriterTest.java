package org.booklore.service.metadata.writer;

import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveOutputStream;
import org.booklore.model.MetadataClearFlags;
import org.booklore.model.dto.settings.AppSettings;
import org.booklore.model.dto.settings.MetadataPersistenceSettings;
import org.booklore.model.entity.AuthorEntity;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.service.ArchiveService;
import org.booklore.service.appsettings.AppSettingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.multipart.MultipartFile;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Enumeration;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import java.net.URLDecoder;

@ExtendWith(MockitoExtension.class)
class EpubMetadataWriterTest {
    @Mock
    private AppSettingService appSettingService;

    @Spy
    private ArchiveService archiveService = new ArchiveService();

    private EpubMetadataWriter writer;
    private BookMetadataEntity metadata;

    @TempDir
    Path tempDir;

    @BeforeEach
    void setUp() {
        appSettingService = mock(AppSettingService.class);
        MetadataPersistenceSettings.FormatSettings epubFormatSettings = MetadataPersistenceSettings.FormatSettings.builder()
                .enabled(true)
                .maxFileSizeInMb(100)
                .build();
        MetadataPersistenceSettings.SaveToOriginalFile saveToOriginalFile = MetadataPersistenceSettings.SaveToOriginalFile.builder()
                .epub(epubFormatSettings)
                .build();
        MetadataPersistenceSettings metadataPersistenceSettings = new MetadataPersistenceSettings();
        metadataPersistenceSettings.setSaveToOriginalFile(saveToOriginalFile);

        AppSettings appSettings = mock(AppSettings.class);
        when(appSettings.getMetadataPersistenceSettings()).thenReturn(metadataPersistenceSettings);
        when(appSettingService.getAppSettings()).thenReturn(appSettings);

        writer = new EpubMetadataWriter(appSettingService, archiveService);
        metadata = new BookMetadataEntity();
        metadata.setTitle("Test Book");
        AuthorEntity author = new AuthorEntity();
        author.setName("Test Author");
        metadata.setAuthors(List.of(author));
    }

    @Nested
    @DisplayName("Metadata writing Tests")
    class MetadataWritingTests {
        @Test
        @DisplayName("Should only overwrite authors of EPUB metadata")
        void writeMetadata_withAuthor_onlyAuthor() throws IOException {
            StringBuilder existingMetadata = new StringBuilder();
            existingMetadata.append("<metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">");
            existingMetadata.append("<dc:creator id=\"creator02\">Alice</dc:creator>");
            existingMetadata.append("<meta property=\"role\" refines=\"#creator02\">ill</meta>");
            existingMetadata.append("</metadata>");
            String opfContent = String.format("""
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        %s
                    </package>
                    """, existingMetadata);
            File epubFile = createEpubWithOpf(opfContent, "test-metadata-" + System.nanoTime() + ".epub");

            assertDoesNotThrow(() -> writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags()));

            assertTrue(epubFile.exists());
            assertTrue(epubFile.length() > 0);
            try (ZipFile zf = new ZipFile(epubFile)) {
                ZipEntry ze = zf.getEntry("OEBPS/content.opf");
                try (InputStream is = zf.getInputStream(ze)) {
                    byte[] fileBytes = is.readAllBytes();
                    String fileString = new String(fileBytes);
                    assertTrue(fileString.contains("id=\"creator02\""));
                }
            }
        }

        @Test
        @DisplayName("Should remove extraneous refines in EPUB3")
        void writeMetadata_removesMissingRefines() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <other id="example">Example</other>

                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <meta refines="#example" property="identifier-type">wizard</meta>
                            <meta refines="#example2" property="source-of">magic</meta>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-role-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).doesNotContain("refines=\"#example2\"");
            assertThat(content).contains("refines=\"#example\"");
        }

        @Test
        @DisplayName("Should sort package children in EPUB3")
        void writeMetadata_shouldSortPackageChildren() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <manifest></manifest>
                        <collection></collection>
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-sort-package-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);

            int manifestIndex = content.indexOf("<manifest");
            int metadataIndex = content.indexOf("<metadata");
            int spineIndex = content.indexOf("<spine");
            int collectionIndex = content.indexOf("<collection");

            assertThat(metadataIndex).isLessThan(manifestIndex);
            assertThat(manifestIndex).isLessThan(spineIndex);
            assertThat(spineIndex).isLessThan(collectionIndex);
        }

        @Test
        @DisplayName("Should not flatten collections in EPUB3")
        void writeMetadata_shouldNotFlattenCollections() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <manifest></manifest>
                        <collection><collection></collection></collection>
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-sort-package-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);

            assertThat(content.replaceAll("([\\s\n])+", " "))
                    .contains("<collection> <collection/> </collection>");
        }
    }

    @Nested
    @DisplayName("URL Decoding Tests")
    class UrlDecodingTests {

        @Test
        @DisplayName("Should properly handle URL-encoded href values in manifest")
        void writeMetadataToFile_withUnicodeHref_handlesDecoding() throws IOException {
            byte[] epubContent = createEpubWithUnicodeCoverHref();
            File epubFile = tempDir.resolve("test_unicode.epub").toFile();
            Files.write(epubFile.toPath(), epubContent);

            assertDoesNotThrow(() -> writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags()));

            assertTrue(epubFile.exists());
            assertTrue(epubFile.length() > 0);
        }
    }

    @Nested
    @DisplayName("Whitespace Tests")
    class WhitespaceTests {
        @Test
        @DisplayName("Should not add extra whitespace lines on repeated saves")
        void saveMetadataToFile_repeatedSaves_shouldNotInflateWhitespace() throws IOException {
            String initialOpfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Original Title</dc:title>
                            <dc:creator>Original Author</dc:creator>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(initialOpfContent, "test-whitespace-" + System.nanoTime() + ".epub");

            BookMetadataEntity newMeta = new BookMetadataEntity();
            newMeta.setTitle("Updated Title");
            AuthorEntity author = new AuthorEntity();
            author.setName("Updated Author");
            newMeta.setAuthors(List.of(author));

            writer.saveMetadataToFile(epubFile, newMeta, new MetadataClearFlags());
            String contentAfterFirstSave = readOpfContent(epubFile);

            newMeta.setTitle("Updated Title 2"); // Change title to force write
            writer.saveMetadataToFile(epubFile, newMeta, new MetadataClearFlags());
            String contentAfterSecondSave = readOpfContent(epubFile);

            long lines1 = contentAfterFirstSave.lines().count();
            long lines2 = contentAfterSecondSave.lines().count();

            assertTrue(Math.abs(lines2 - lines1) <= 2, "Line count should be stable");
            assertTrue(!contentAfterSecondSave.contains("\n\n"), "Should not contain double newlines");
        }
    }

    @Nested
    @DisplayName("EPUB3 Creator Metadata Tests")
    class Epub3CreatorTests {

        @Test
        @DisplayName("Should use meta refines for file-as in EPUB3")
        void epub3_shouldUseMetaRefines_forFileAs() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-creator-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            Document doc = parseOpf(epubFile);
            NodeList creators = doc.getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", "creator");
            assertThat(creators.getLength()).isGreaterThan(0);

            Element creator = (Element) creators.item(0);
            assertThat(creator.getTextContent()).isEqualTo("Test Author");
            assertThat(creator.getAttribute("id")).isNotEmpty();

            // Should NOT have opf:file-as or opf:role attributes
            String fileAsAttr = creator.getAttributeNS("http://www.idpf.org/2007/opf", "file-as");
            String roleAttr = creator.getAttributeNS("http://www.idpf.org/2007/opf", "role");
            assertThat(fileAsAttr).isEmpty();
            assertThat(roleAttr).isEmpty();

            // Should have meta refines elements instead
            String creatorId = creator.getAttribute("id");
            String opfContent2 = readOpfContent(epubFile);
            assertThat(opfContent2).contains("refines=\"#" + creatorId + "\"");
            assertThat(opfContent2).contains("property=\"file-as\"");
            assertThat(opfContent2).contains("property=\"role\"");
        }

        @Test
        @DisplayName("Should include role with marc:relators scheme in EPUB3")
        void epub3_shouldIncludeRoleScheme() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-role-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("scheme=\"marc:relators\"");
            assertThat(content).contains(">aut<");
        }
    }

    @Nested
    @DisplayName("EPUB2 Creator Metadata Tests")
    class Epub2CreatorTests {

        @Test
        @DisplayName("Should use opf:file-as attribute on dc:creator in EPUB2")
        void epub2_shouldUseOpfAttributes() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-epub2-creator-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("opf:file-as=");
            assertThat(content).contains("opf:role=");
            // Should NOT have meta refines for creators
            assertThat(content).doesNotContain("property=\"file-as\"");
            assertThat(content).doesNotContain("property=\"role\"");
        }

        @Test
        @DisplayName("Should preserve EPUB2 structure without EPUB3 constructs")
        void epub2_shouldNotContainEpub3Constructs() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>EPUB2 Book</dc:title>
                        </metadata>
                    </package>""";

            metadata.setSubtitle("A Subtitle");
            metadata.setSeriesName("Test Series");
            metadata.setSeriesNumber(3.0f);
            metadata.setPageCount(200);

            File epubFile = createEpubWithOpf(opfContent, "test-epub2-no-epub3-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            // EPUB2 should not have prefix attribute on package
            assertThat(content).doesNotContain("prefix=");
            // EPUB2 should not have property= metas for series
            assertThat(content).doesNotContain("property=\"belongs-to-collection\"");
            assertThat(content).doesNotContain("property=\"collection-type\"");
            assertThat(content).doesNotContain("property=\"group-position\"");
            // EPUB2 should not have property= metas for subtitles
            assertThat(content).doesNotContain("property=\"title-type\"");
        }
    }

    @Nested
    @DisplayName("ZIP Entry Tests")
    class MimetypeZipTests {

        @Test
        @DisplayName("Should handle duplicate entries in zip")
        void saveMetadata_handlesDuplicateCovers() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Original Title</dc:title>
                            <meta name="cover" content="cover-image"/>
                        </metadata>
                        <manifest>
                            <item id="cover-image" href="cover.png" media-type="text/plain" properties="cover-image"/>
                        </manifest>
                    </package>""";

            byte[] coverImageA = new byte[]{0x0A};
            byte[] coverImageB = new byte[]{0x0B};
            byte[] coverImageC = new byte[]{0x0C};

            File epubFile = tempDir.resolve("test-duplicate-" + System.nanoTime() + ".epub").toFile();

            try (var zos = new ZipArchiveOutputStream(new FileOutputStream(epubFile))) {
                String containerXml = """
                <?xml version="1.0" encoding="UTF-8"?>
                <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                    <rootfiles>
                        <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
                    </rootfiles>
                </container>
                """;

                zos.putArchiveEntry(new ZipArchiveEntry("mimetype"));
                zos.write("application/epub+zip".getBytes(StandardCharsets.UTF_8));
                zos.closeArchiveEntry();

                zos.putArchiveEntry(new ZipArchiveEntry("META-INF/container.xml"));
                zos.write(containerXml.getBytes(StandardCharsets.UTF_8));
                zos.closeArchiveEntry();

                zos.putArchiveEntry(new ZipArchiveEntry("content.opf"));
                zos.write(opfContent.getBytes(StandardCharsets.UTF_8));
                zos.closeArchiveEntry();

                zos.putArchiveEntry(new ZipArchiveEntry("cover.png"));
                zos.write(coverImageA);
                zos.closeArchiveEntry();

                zos.putArchiveEntry(new ZipArchiveEntry("cover.png"));
                zos.write(coverImageB);
                zos.closeArchiveEntry();
            }

            writer.replaceCoverImageFromBytes(epubFile, coverImageC);

            try (ZipFile zf = new ZipFile(epubFile)) {
                var entry = zf.getEntry("cover.png");

                try (InputStream is = zf.getInputStream(entry)) {
                    assertThat(is.readAllBytes()).isEqualTo(coverImageC);
                }
            }
        }

        @Test
        @DisplayName("Should store mimetype as first uncompressed entry in ZIP")
        void saveMetadata_shouldStoreMimetypeFirst() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Original Title</dc:title>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-mimetype-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            try (ZipFile zf = new ZipFile(epubFile)) {
                Enumeration<? extends ZipEntry> entries = zf.entries();
                assertThat(entries.hasMoreElements()).isTrue();

                ZipEntry firstEntry = entries.nextElement();
                assertThat(firstEntry.getName()).isEqualTo("mimetype");
                assertThat(firstEntry.getMethod()).isEqualTo(ZipEntry.STORED);

                // Verify mimetype content
                try (InputStream is = zf.getInputStream(firstEntry)) {
                    String content = new String(is.readAllBytes(), StandardCharsets.UTF_8);
                    assertThat(content).isEqualTo("application/epub+zip");
                }
            }
        }

        @Test
        @DisplayName("Should not duplicate mimetype entry in ZIP")
        void saveMetadata_shouldNotDuplicateMimetype() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Original Title</dc:title>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-no-dup-mimetype-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            try (ZipFile zf = new ZipFile(epubFile)) {
                int mimetypeCount = 0;
                Enumeration<? extends ZipEntry> entries = zf.entries();
                while (entries.hasMoreElements()) {
                    if ("mimetype".equals(entries.nextElement().getName())) {
                        mimetypeCount++;
                    }
                }
                assertThat(mimetypeCount).isEqualTo(1);
            }
        }

        @Test
        @DisplayName("Should handle file names with a literal plus sign")
        void saveMetadata_handlesPlus() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Original Title</dc:title>
                            <meta name="cover" content="cover-image"/>
                        </metadata>
                        <manifest>
                            <item id="cover-image" href="cover+example.bin" media-type="application/octet-stream" properties="cover-image"/>
                        </manifest>
                    </package>""";

            byte[] coverImageA = new byte[]{0x0A};
            byte[] coverImageB = new byte[]{0x0B};

            File epubFile = tempDir.resolve("test-duplicate-" + System.nanoTime() + ".epub").toFile();

            try (var zos = new ZipArchiveOutputStream(new FileOutputStream(epubFile))) {
                String containerXml = """
                <?xml version="1.0" encoding="UTF-8"?>
                <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                    <rootfiles>
                        <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
                    </rootfiles>
                </container>
                """;

                zos.putArchiveEntry(new ZipArchiveEntry("mimetype"));
                zos.write("application/epub+zip".getBytes(StandardCharsets.UTF_8));
                zos.closeArchiveEntry();

                zos.putArchiveEntry(new ZipArchiveEntry("META-INF/container.xml"));
                zos.write(containerXml.getBytes(StandardCharsets.UTF_8));
                zos.closeArchiveEntry();

                zos.putArchiveEntry(new ZipArchiveEntry("content.opf"));
                zos.write(opfContent.getBytes(StandardCharsets.UTF_8));
                zos.closeArchiveEntry();

                zos.putArchiveEntry(new ZipArchiveEntry("cover+example.bin"));
                zos.write(coverImageA);
                zos.closeArchiveEntry();
            }

            writer.replaceCoverImageFromBytes(epubFile, coverImageB);

            try (ZipFile zf = new ZipFile(epubFile)) {
                var entry = zf.getEntry("cover+example.bin");

                try (InputStream is = zf.getInputStream(entry)) {
                    assertThat(is.readAllBytes()).isEqualTo(coverImageB);
                }
            }
        }

    }

    @Nested
    @DisplayName("EPUB3 Series Metadata Tests")
    class Epub3SeriesTests {

        @Test
        @DisplayName("Should use belongs-to-collection for series in EPUB3")
        void epub3_shouldUseBelongsToCollection() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Series Book</dc:title>
                        </metadata>
                    </package>""";

            metadata.setSeriesName("The Dark Tower");
            metadata.setSeriesNumber(3.0f);

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-series-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("property=\"belongs-to-collection\"");
            assertThat(content).contains("The Dark Tower");
            assertThat(content).contains("property=\"collection-type\"");
            assertThat(content).contains("series");
            assertThat(content).contains("property=\"group-position\"");
            assertThat(content).contains(">3<");
        }
    }

    @Nested
    @DisplayName("EPUB2 Series Metadata Tests")
    class Epub2SeriesTests {

        @Test
        @DisplayName("Should use calibre:series convention for series in EPUB2")
        void epub2_shouldUseCalibreSeries() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>Series Book</dc:title>
                        </metadata>
                    </package>""";

            metadata.setSeriesName("Wheel of Time");
            metadata.setSeriesNumber(5.0f);

            File epubFile = createEpubWithOpf(opfContent, "test-epub2-series-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("name=\"calibre:series\"");
            assertThat(content).contains("content=\"Wheel of Time\"");
            assertThat(content).contains("name=\"calibre:series_index\"");
            assertThat(content).contains("content=\"5\"");
            // Should NOT contain EPUB3 series constructs
            assertThat(content).doesNotContain("belongs-to-collection");
            assertThat(content).doesNotContain("collection-type");
            assertThat(content).doesNotContain("group-position");
        }
    }

    @Nested
    @DisplayName("EPUB3 Title Tests")
    class Epub3TitleTests {
        @Test
        @DisplayName("Should add title dc:title with title-type refinement in EPUB3")
        void epub3_shouldAddTitleWithRefinement() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("Main Title");
            assertThat(content).contains("property=\"title-type\"");
            assertThat(content).contains(">main</opf:meta>");
        }

        @Test
        @DisplayName("Should edit title dc:title when subtitle exists in EPUB3")
        void epub3_shouldEditTitleWhenTitleAndSubtitleExist() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Test Book</dc:title>
                            <dc:title id="subtitle-12b45ebf">My Subtitle</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#subtitle-12b45ebf">subtitle</opf:meta>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");
            metadata.setSubtitle("My Subtitle");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("Main Title");
            assertThat(content).contains("property=\"title-type\"");
            assertThat(content).contains(">main</opf:meta>");
            assertThat(content).contains(">subtitle</opf:meta>");
        }

        @Test
        @DisplayName("Should always list primary title first in EPUB3")
        void epub3_shouldHavePrimaryTitleFirst() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="example">Magic</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#example">useless</opf:meta>
                            <dc:title id="main">Main Title</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#main">main</opf:meta>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");
            metadata.setSubtitle("My Subtitle");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);

            System.out.println(content);

            int titleIndex = content.indexOf("id=\"main\"");
            int otherIndex = content.indexOf(">Magic<");

            assertThat(titleIndex).isGreaterThanOrEqualTo(0);
            assertThat(otherIndex).isGreaterThanOrEqualTo(0);
            assertThat(titleIndex).isLessThan(otherIndex);
        }

        @Test
        @DisplayName("Should ignore duplicate title types in EPUB3")
        void epub3_shouldIgnoreDuplicateTitleTypes() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="example1">Main 1</dc:title>
                            <dc:title id="example2">Main 2</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#example1">main</opf:meta>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#example2">main</opf:meta>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);

            assertThat(content).contains(">Main Title<");
            assertThat(content).doesNotContain(">Main 1<");
            assertThat(content).doesNotContain(">Main 2<");
        }

        @Test
        @DisplayName("Should always use first title when no main title exists in EPUB3")
        void epub3_shouldAlwaysUseFirstTitle() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="example1">Subtitle</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#example1">subtitle</opf:meta>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);

            assertThat(content).doesNotContain("<dc:title id=\"example1\"");
            assertThat(content).contains(">Main Title</");
        }

        @Test
        @DisplayName("Should remove scheme when changing title type")
        void epub3_shouldRemoveScheme() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="example1">Example</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" scheme="example" refines="#example1">example</opf:meta>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);

            assertThat(content).doesNotContain("scheme=\"example\"");
        }

        @Test
        @DisplayName("Should reuse title prioritizing exact matches in EPUB3")
        void epub3_shouldReuseExactMatchTitles() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="example1">Main 1</dc:title>
                            <dc:title id="example2">Main 2</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#example1">main</opf:meta>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#example2">main</opf:meta>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main 2");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);

            assertThat(content).doesNotContain("<dc:title id=\"example1\">Main 1</dc:title>");
            assertThat(content).contains("<dc:title id=\"example2\">Main 2</dc:title>");
        }

        @Test
        @DisplayName("Should add title dc:title when no title-type refinement in EPUB3")
        void epub3_shouldAddTitleWhenNoRefinement() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Main Title</dc:title>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains(">Test Book<");
            assertThat(content).doesNotContain(">Main Title<");
            assertThat(content).contains("property=\"title-type\"");
            assertThat(content).contains(">main</opf:meta>");
        }

        @Test
        @DisplayName("Should update title dc:title with title-type refinement in EPUB3")
        void epub3_shouldUpdateTitleWithRefinement() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="title-12b45ebf">Main Title</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#title-12b45ebf">main</opf:meta>
                        </metadata>
                    </package>""";

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains(">Test Book<");
            assertThat(content).doesNotContain(">Main Title<");
            assertThat(content).contains("property=\"title-type\"");
            assertThat(content).contains(">main</opf:meta>");
        }

        @Test
        @DisplayName("Should remove refinement when title is removed")
        void epub3_shouldRemoveRefinementWhenRemovingTitle() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="title-12b45ebf">Main Title</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#title-12b45ebf">main</opf:meta>
                        </metadata>
                    </package>""";

            var clearFlags = new MetadataClearFlags();
            clearFlags.setTitle(true);

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, clearFlags);

            String content = readOpfContent(epubFile);
            assertThat(content).doesNotContain(">main</opf:meta>");
        }

        @Test
        @DisplayName("Should do nothing when no title and title is removed")
        void epub3_shouldSaveNoTitleWhenAlreadyNoTitle() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        </metadata>
                    </package>""";

            var flags = new MetadataClearFlags();
            flags.setTitle(true);
            metadata.setTitle(null);

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-title-" + System.nanoTime() + ".epub");

            writer.saveMetadataToFile(epubFile, metadata, flags);

            String content = readOpfContent(epubFile);
            assertThat(content).doesNotContain(">main</opf:meta>");
        }
    }

    @Nested
    @DisplayName("EPUB3 Subtitle Tests")
    class Epub3SubtitleTests {

        @Test
        @DisplayName("Should add subtitle as separate dc:title with title-type refinement in EPUB3")
        void epub3_shouldAddSubtitleWithRefinement() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Main Title</dc:title>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");
            metadata.setSubtitle("A Great Subtitle");

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-subtitle-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("A Great Subtitle");
            assertThat(content).contains("property=\"title-type\"");
            assertThat(content).contains(">subtitle<");
        }

        @Test
        @DisplayName("Should remove refinement when subtitle is removed")
        void epub3_shouldRemoveRefinementWhenRemovingSubtitle() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title id="#subtitle-12b45ebf">Subtitle</dc:title>
                            <opf:meta xmlns:opf="http://www.idpf.org/2007/opf" property="title-type" refines="#subtitle-12b45ebf">subtitle</opf:meta>
                        </metadata>
                    </package>""";

            metadata.setSubtitle(null);

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-subtitle-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).doesNotContain(">subtitle</opf:meta>");
        }

        @Test
        @DisplayName("Should do nothing when no subtitle and subtitle is removed")
        void epub3_shouldSaveNoSubtitleWhenAlreadyNoSubtitle() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        </metadata>
                    </package>""";

            metadata.setSubtitle(null);

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-subtitle-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).doesNotContain(">subtitle</opf:meta>");
        }
    }

    @Nested
    @DisplayName("EPUB2 Subtitle Tests")
    class Epub2SubtitleTests {

        @Test
        @DisplayName("Should store subtitle via booklore:subtitle metadata in EPUB2 without modifying dc:title")
        void epub2_shouldStoreSubtitleInBookloreMeta() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>Main Title</dc:title>
                        </metadata>
                    </package>""";

            metadata.setTitle("Main Title");
            metadata.setSubtitle("A Great Subtitle");

            File epubFile = createEpubWithOpf(opfContent, "test-epub2-subtitle-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            // Title should remain unchanged (not appended with subtitle)
            assertThat(content).contains(">Main Title<");
            assertThat(content).doesNotContain("Main Title: A Great Subtitle");
            // Subtitle should be stored via booklore:subtitle metadata
            assertThat(content).contains("name=\"booklore:subtitle\"");
            assertThat(content).contains("content=\"A Great Subtitle\"");
            // Should NOT have EPUB3 title-type refinement
            assertThat(content).doesNotContain("property=\"title-type\"");
        }
    }

    @Nested
    @DisplayName("EPUB3 Booklore Metadata Tests")
    class Epub3BookloreMetadataTests {

        @Test
        @DisplayName("Should use property attribute for booklore metadata in EPUB3")
        void epub3_shouldUsePropertyAttribute() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                    </package>""";

            metadata.setPageCount(350);

            File epubFile = createEpubWithOpf(opfContent, "test-epub3-booklore-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("property=\"booklore:page_count\"");
            assertThat(content).contains(">350<");
            assertThat(content).contains("prefix=");
            assertThat(content).contains("booklore:");
        }
    }

    @Nested
    @DisplayName("EPUB2 Booklore Metadata Tests")
    class Epub2BookloreMetadataTests {

        @Test
        @DisplayName("Should use name/content attributes for booklore metadata in EPUB2")
        void epub2_shouldUseNameContentAttributes() throws Exception {
            String opfContent = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                    </package>""";

            metadata.setPageCount(350);

            File epubFile = createEpubWithOpf(opfContent, "test-epub2-booklore-" + System.nanoTime() + ".epub");
            writer.saveMetadataToFile(epubFile, metadata, new MetadataClearFlags());

            String content = readOpfContent(epubFile);
            assertThat(content).contains("name=\"booklore:page_count\"");
            assertThat(content).contains("content=\"350\"");
            // Should NOT have EPUB3 prefix attribute
            assertThat(content).doesNotContain("prefix=");
            // Should NOT use property= form
            assertThat(content).doesNotContain("property=\"booklore:");
        }
    }

    @Nested
    @DisplayName("Cover Tests")
    class CoverTests {
        @Test
        void shouldCreateManifestItemIfNoneExist() throws Exception {
            var thumbnailData = new byte[]{0x01, 0x02, 0x03};

            File epubFile = createEpubWithOpf(
                    """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                    </package>
                    """,
                    "no-cover-" + System.nanoTime() + ".epub"
            );

            writer.replaceCoverImageFromBytes(epubFile, thumbnailData);

            String content = readOpfContent(epubFile);
            assertThat(content).contains("href=\"cover.");
        }

        @Test
        void shouldAddEpub3CoverImageTag() throws Exception {
            var thumbnailData = new byte[]{0x01, 0x02, 0x03};

            File epubFile = createEpubWithOpf(
                    """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                    </package>
                    """,
                    "no-cover-" + System.nanoTime() + ".epub"
            );

            writer.replaceCoverImageFromBytes(epubFile, thumbnailData);

            String content = readOpfContent(epubFile);
            assertThat(content).contains("properties=\"cover-image\"");
        }

        @Test
        void shouldAllowOnlyOneCoverImagePropertiesEpub3() throws Exception {
            var thumbnailData = new byte[]{0x01, 0x02, 0x03};

            File epubFile = createEpubWithOpf(
                    """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                            <dc:title>Test Book</dc:title>
                        </metadata>
                        <manifest>
                            <item href="foo" properties="cover-image" media-type="application/octet-stream" />
                            <item href="bar" properties="cover-image" media-type="application/octet-stream" />
                        </manifest>
                    </package>
                    """,
                    "cover-" + System.nanoTime() + ".epub"
            );

            writer.replaceCoverImageFromBytes(epubFile, thumbnailData);

            String content = readOpfContent(epubFile);
            var pattern = Pattern.compile("properties=\"cover-image\"");
            var matcher = pattern.matcher(content);
            int count = 0;
            while (matcher.find()) {
                count++;
            }
            assertThat(count).isEqualTo(1);
        }

        @Test
        void shouldMitigateMediaTypeMismatch() throws Exception {
            var thumbnailData = new byte[]{0x01, 0x02, 0x03};

            File epubFile = createEpubWithOpf(
                    """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                        </metadata>
                        <manifest>
                            <item href="cover.bin" id="cover" properties="cover-image" media-type="image/png" />
                        </manifest>
                    </package>
                    """,
                    "no-cover-" + System.nanoTime() + ".epub"
            );

            writer.replaceCoverImageFromBytes(epubFile, thumbnailData);

            String content = readOpfContent(epubFile);

            // Removes properties from existing
            assertThat(content).contains("<item href=\"cover.bin\" id=\"cover\" media-type=\"image/png\"/>");

            // And creates a new item with the prop
            assertThat(content).containsPattern("<item href=\"cover-[^\"]+\\.bin\" id=\"cover-[^\"]+\" media-type=\"application/octet-stream\" properties=\"cover-image\"/>.*");
        }

    }

    private Document parseOpf(File epubFile) throws Exception {
        try (ZipFile zf = new ZipFile(epubFile)) {
            ZipEntry ze = zf.getEntry("OEBPS/content.opf");
            try (InputStream is = zf.getInputStream(ze)) {
                DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
                factory.setNamespaceAware(true);
                DocumentBuilder builder = factory.newDocumentBuilder();
                return builder.parse(is);
            }
        }
    }

    private String readOpfContent(File epubFile) throws IOException {
        try (ZipFile zf = new ZipFile(epubFile)) {
            ZipEntry ze = zf.getEntry("OEBPS/content.opf");
            try (InputStream is = zf.getInputStream(ze)) {
                return new String(is.readAllBytes(), StandardCharsets.UTF_8);
            }
        }
    }

    private File createEpubWithOpf(String opfContent, String filename) throws IOException {
        File epubFile = tempDir.resolve(filename).toFile();

        String containerXml = """
                <?xml version="1.0" encoding="UTF-8"?>
                <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                    <rootfiles>
                        <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
                    </rootfiles>
                </container>
                """;

        try (ZipOutputStream zos = new ZipOutputStream(new FileOutputStream(epubFile))) {
            zos.putNextEntry(new ZipEntry("mimetype"));
            zos.write("application/epub+zip".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("META-INF/container.xml"));
            zos.write(containerXml.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("OEBPS/content.opf"));
            zos.write(opfContent.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }

        return epubFile;
    }

    private byte[] createEpubWithUnicodeCoverHref() throws IOException {
        String opfContent = """
                <?xml version="1.0" encoding="UTF-8"?>
                <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        <dc:title>Test Book with Unicode Cover</dc:title>
                        <dc:creator>Test Author</dc:creator>
                        <meta name="cover" content="cover-image"/>
                    </metadata>
                    <manifest>
                        <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
                        <item id="cover-image" href="cover%C3%A1.png" media-type="image/png" properties="cover-image"/>
                        <item id="text" href="index.html" media-type="application/xhtml+xml"/>
                    </manifest>
                    <spine toc="ncx">
                        <itemref idref="text"/>
                    </spine>
                </package>
                """;

        String containerXml = """
                <?xml version="1.0" encoding="UTF-8"?>
                <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                    <rootfiles>
                        <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
                    </rootfiles>
                </container>
                """;

        String htmlContent = """
                <?xml version="1.0" encoding="UTF-8"?>
                <!DOCTYPE html>
                <html xmlns="http://www.w3.org/1999/xhtml">
                <head>
                    <title>Test</title>
                </head>
                <body>
                    <h1>Test Content</h1>
                </body>
                </html>
                """;

        String ncxContent = """
                <?xml version="1.0" encoding="UTF-8"?>
                <!DOCTYPE ncx PUBLIC "-//NISO//DTD ncx 2005-1//EN"
                    "http://www.daisy.org/z3986/2005/ncx-2005-1.dtd">
                <ncx version="2005-1" xml:lang="en">
                    <head>
                        <meta name="dtb:uid" content="test-book"/>
                    </head>
                    <docTitle>
                        <text>Test Book</text>
                    </docTitle>
                    <navMap>
                        <navPoint id="navpoint-1" playOrder="1">
                            <navLabel>
                                <text>Test</text>
                            </navLabel>
                            <content src="index.html"/>
                        </navPoint>
                    </navMap>
                </ncx>
                """;

        byte[] coverImage = createMinimalPngImage();

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {

            zos.putNextEntry(new ZipEntry("mimetype"));
            zos.write("application/epub+zip".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("META-INF/container.xml"));
            zos.write(containerXml.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("OEBPS/content.opf"));
            zos.write(opfContent.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("OEBPS/index.html"));
            zos.write(htmlContent.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("OEBPS/toc.ncx"));
            zos.write(ncxContent.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            String decodedCoverPath = URLDecoder.decode("cover%C3%A1.png", StandardCharsets.UTF_8);
            zos.putNextEntry(new ZipEntry("OEBPS/" + decodedCoverPath));
            zos.write(coverImage);
            zos.closeEntry();
        }

        return baos.toByteArray();
    }

    private byte[] createMinimalPngImage() {
        return new byte[]{
                (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
                0x00, 0x00, 0x00, 0x0D,
                0x49, 0x48, 0x44, 0x52,
                0x00, 0x00, 0x00, 0x01,
                0x00, 0x00, 0x00, 0x01,
                0x08, 0x06,
                0x00, 0x00, 0x00,
                (byte) 0x90, (byte) 0x77, (byte) 0x53, (byte) 0xDE,
                0x00, 0x00, 0x00, 0x0A,
                0x49, 0x44, 0x41, 0x54,
                0x78, (byte) 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05,
                0x00, 0x01,
                0x0D, (byte) 0x0A, 0x2D, (byte) 0xB4,
                0x00, 0x00, 0x00, 0x00,
                0x49, 0x45, 0x4E, 0x44,
                (byte) 0xAE, 0x42, 0x60, (byte) 0x82
        };
    }
}

