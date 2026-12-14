package org.booklore.service.metadata.writer;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.booklore.model.MetadataClearFlags;
import org.booklore.model.dto.settings.MetadataPersistenceSettings;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.service.ArchiveService;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.util.MimeDetector;
import org.booklore.util.SecureXmlUtils;
import org.booklore.util.epub.EpubContentReader;
import org.booklore.util.epub.EpubContentWriter;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.SAXException;

import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.Transformer;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.function.Predicate;
import java.util.stream.IntStream;
import java.util.stream.Stream;

@Slf4j
@Component
@RequiredArgsConstructor
public class EpubMetadataWriter implements MetadataWriter {

    private static final String DC_NS = "http://purl.org/dc/elements/1.1/";
    private static final String OPF_NS = "http://www.idpf.org/2007/opf";
    private static final Pattern CALIBRE_PREFIX_PATTERN = Pattern.compile("calibre:\\s*https?://[^\\s]+");
    private final AppSettingService appSettingService;
    private final ArchiveService archiveService;

    @Override
    public void saveMetadataToFile(File epubFile, BookMetadataEntity metadata, MetadataClearFlags clear) {
        if (!shouldSaveMetadataToFile(epubFile)) {
            return;
        }

        File backupFile = new File(epubFile.getParentFile(), epubFile.getName() + ".bak");
        try {
            Files.copy(epubFile.toPath(), backupFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException ex) {
            log.warn("Failed to create backup of EPUB {}: {}", epubFile.getName(), ex.getMessage());
            return;
        }
        Path tempDir = null;
        try {
            tempDir = Files.createTempDirectory("epub_edit_" + UUID.randomUUID());
            archiveService.extractToDirectory(epubFile.toPath(), tempDir);

            Path opfPath = findOpfPath(tempDir);

            DocumentBuilder builder = SecureXmlUtils.createSecureDocumentBuilder(true);
            Document opfDoc = builder.parse(opfPath.toFile());

            Element metadataElement = getOrCreateMetadataElement(opfDoc);

            boolean[] hasChanges = {false};
            MetadataCopyHelper helper = new MetadataCopyHelper(metadata);

            helper.copyTitle(clear != null && clear.isTitle(), val -> {
                if (isEpub3(opfDoc)) {
                    if (replaceEpub3Title(metadataElement, opfDoc, "main", val)) {
                        hasChanges[0] = true;
                    }
                } else {
                    replaceAndTrackChange(opfDoc, metadataElement, "title", DC_NS, val, hasChanges);
                }
            });

            helper.copySubtitle(clear != null && clear.isSubtitle(), val -> {
                if (isEpub3(opfDoc)) {
                    if (replaceEpub3Title(metadataElement, opfDoc, "subtitle", val)) {
                        hasChanges[0] = true;
                    }
                }

                // EPUB2: subtitle is stored only via booklore:subtitle metadata (written in addBookloreMetadata).
                // No modification to dc:title is needed — this preserves round-trip fidelity.
            });

            helper.copyDescription(clear != null && clear.isDescription(), val -> replaceAndTrackChange(opfDoc, metadataElement, "description", DC_NS, val, hasChanges));
            helper.copyPublisher(clear != null && clear.isPublisher(), val -> replaceAndTrackChange(opfDoc, metadataElement, "publisher", DC_NS, val, hasChanges));
            helper.copyPublishedDate(clear != null && clear.isPublishedDate(), val -> replaceAndTrackChange(opfDoc, metadataElement, "date", DC_NS, val != null ? val.toString() : null, hasChanges));
            helper.copyLanguage(clear != null && clear.isLanguage(), val -> replaceAndTrackChange(opfDoc, metadataElement, "language", DC_NS, val, hasChanges));

            helper.copyAuthors(clear != null && clear.isAuthors(), names -> {
                removeCreatorsByRole(metadataElement, "");
                removeCreatorsByRole(metadataElement, "aut");
                if (names != null) {
                    for (String name : names) {
                        String[] parts = name.split(" ", 2);
                        String first = parts.length > 1 ? parts[0] : "";
                        String last = parts.length > 1 ? parts[1] : parts[0];
                        String fileAs = last + ", " + first;
                        metadataElement.appendChild(createCreatorElement(opfDoc, metadataElement, name, fileAs, "aut"));
                    }
                }
                hasChanges[0] = true;
            });

            helper.copyCategories(clear != null && clear.isCategories(), categories -> {
                removeElementsByTagNameNS(metadataElement, DC_NS, "subject");
                if (categories != null) {
                    for (String cat : categories.stream().map(String::trim).distinct().toList()) {
                        metadataElement.appendChild(createSubjectElement(opfDoc, cat));
                    }
                }
                hasChanges[0] = true;
            });

            helper.copySeriesName(clear != null && clear.isSeriesName(), val -> {
                replaceBelongsToCollection(metadataElement, opfDoc, metadata.getSeriesName(), metadata.getSeriesNumber(), hasChanges);
            });

            helper.copySeriesNumber(clear != null && clear.isSeriesNumber(), val -> {
                replaceBelongsToCollection(metadataElement, opfDoc, metadata.getSeriesName(), metadata.getSeriesNumber(), hasChanges);
            });

            helper.copyIsbn13(clear != null && clear.isIsbn13(), val -> {
                removeIdentifierByUrn(metadataElement, "isbn");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "isbn", val));
                }
                hasChanges[0] = true;
            });
            helper.copyIsbn10(clear != null && clear.isIsbn10(), val -> {
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "isbn", val));
                }
                hasChanges[0] = true;
            });
            helper.copyAsin(clear != null && clear.isAsin(), val -> {
                removeIdentifierByUrn(metadataElement, "amazon");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "amazon", val));
                }
                hasChanges[0] = true;
            });
            helper.copyOpenlibraryId(clear != null && clear.isOpenlibraryId(), val -> {
                removeIdentifierByUrn(metadataElement, "openlibrary");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "openlibrary", val));
                }
                hasChanges[0] = true;
            });
            helper.copyGoodreadsId(clear != null && clear.isGoodreadsId(), val -> {
                removeIdentifierByUrn(metadataElement, "goodreads");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "goodreads", val));
                }
                hasChanges[0] = true;
            });
            helper.copyGoogleId(clear != null && clear.isGoogleId(), val -> {
                removeIdentifierByUrn(metadataElement, "google");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "google", val));
                }
                hasChanges[0] = true;
            });
            helper.copyComicvineId(clear != null && clear.isComicvineId(), val -> {
                removeIdentifierByUrn(metadataElement, "comicvine");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "comicvine", val));
                }
                hasChanges[0] = true;
            });
            helper.copyHardcoverId(clear != null && clear.isHardcoverId(), val -> {
                removeIdentifierByUrn(metadataElement, "hardcover");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "hardcover", val));
                }
                hasChanges[0] = true;
            });
            helper.copyHardcoverBookId(clear != null && clear.isHardcoverBookId(), val -> {
                removeIdentifierByUrn(metadataElement, "hardcoverbook");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "hardcoverbook", val));
                }
                hasChanges[0] = true;
            });
            helper.copyLubimyczytacId(clear != null && clear.isLubimyczytacId(), val -> {
                removeIdentifierByUrn(metadataElement, "lubimyczytac");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "lubimyczytac", val));
                }
                hasChanges[0] = true;
            });
            helper.copyRanobedbId(clear != null && clear.isRanobedbId(), val -> {
                removeIdentifierByUrn(metadataElement, "ranobedb");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "ranobedb", val));
                }
                hasChanges[0] = true;
            });
            helper.copyApplebooksId(clear != null && clear.isApplebooksId(), val -> {
                removeIdentifierByUrn(metadataElement, "applebooks");
                if (val != null && !val.isBlank()) {
                    metadataElement.appendChild(createIdentifierElement(opfDoc, "applebooks", val));
                }
                hasChanges[0] = true;
            });

            if (!hasChanges[0] && hasBookloreMetadataChanges(metadataElement, metadata)) {
                hasChanges[0] = true;
            }

            if (hasChanges[0]) {
                addBookloreMetadata(metadataElement, opfDoc, metadata);
                cleanupCalibreArtifacts(metadataElement, opfDoc);
                organizeMetadataElements(metadataElement);
                removeInvalidMetaRefines(metadataElement, opfDoc);
                removeEmptyTextNodes(opfDoc);
                organizePackageElements(opfDoc);
                Transformer transformer = TransformerFactory.newInstance().newTransformer();
                transformer.setOutputProperty(OutputKeys.INDENT, "yes");
                transformer.setOutputProperty(OutputKeys.ENCODING, "UTF-8");
                transformer.transform(new DOMSource(opfDoc), new StreamResult(opfPath.toFile()));

                File tempEpub = new File(epubFile.getParentFile(), epubFile.getName() + ".tmp");
                EpubContentWriter.createEpubFromDirectory(tempDir, tempEpub.toPath());

                if (!epubFile.delete()) throw new IOException("Could not delete original EPUB");
                if (!tempEpub.renameTo(epubFile)) throw new IOException("Could not rename temp EPUB");

                log.info("Metadata updated in EPUB: {}", epubFile.getName());
            } else {
                log.info("No changes detected. Skipping EPUB write for: {}", epubFile.getName());
            }
        } catch (Exception e) {
            log.warn("Failed to write metadata to EPUB file {}: {}", epubFile.getName(), e.getMessage(), e);
            if (backupFile.exists()) {
                try {
                    Files.copy(backupFile.toPath(), epubFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
                    log.info("Restored EPUB from backup: {}", epubFile.getName());
                } catch (IOException io) {
                    log.error("Failed to restore EPUB from backup for {}: {}", epubFile.getName(), io.getMessage(), io);
                }
            }
        } finally {
            if (tempDir != null) {
                deleteDirectoryRecursively(tempDir);
            }
            if (backupFile.exists()) {
                try {
                    Files.delete(backupFile.toPath());
                } catch (IOException ex) {
                    log.warn("Failed to delete backup for {}: {}", epubFile.getName(), ex.getMessage());
                }
            }
        }
    }

    private void replaceAndTrackChange(Document doc, Element parent, String tag, String ns, String val, boolean[] flag) {
        if (replaceElementText(doc, parent, tag, ns, val, false)) flag[0] = true;
    }

    private Optional<Element> getChild(Element parent, String namespaceUri, String tagName) {
        var children = getChildren(parent, namespaceUri, tagName);

        if (children.isEmpty()) {
            return Optional.empty();
        }

        return Optional.of(children.getFirst());
    }

    private Stream<Node> asNodeStream(NodeList nodeList) {
        return IntStream.range(0, nodeList.getLength())
                .mapToObj(nodeList::item);
    }

    private Stream<Element> asElementStream(NodeList nodeList) {
        return asNodeStream(nodeList)
            .filter(n -> n.getNodeType() == Node.ELEMENT_NODE)
            .filter(Element.class::isInstance)
            .map(Element.class::cast);
    }

    private List<Element> asElementList(NodeList nodeList) {
        return asElementStream(nodeList).toList();
    }

    private List<Element> getChildren(Element parent, String namespaceUri, String tagName) {
        return asElementStream(parent.getChildNodes())
                .filter(e -> e.getNamespaceURI() != null && e.getNamespaceURI().equals(namespaceUri))
                .filter(e -> e.getLocalName().equals(tagName))
                .toList();
    }

    private Element getOrCreateChild(Element parent, String namespace, String tagName) {
        return getChild(parent, namespace, tagName)
                .orElseGet(() -> {
                    Element element = parent.getOwnerDocument().createElementNS(namespace, tagName);
                    parent.appendChild(element);
                    return element;
                });
    }

    private Element getOrCreateMetadataElement(Document doc) {
        return getOrCreateChild(doc.getDocumentElement(), OPF_NS, "metadata");
    }

    public Element getOrCreateManifestElement(Document doc) {
        return getOrCreateChild(doc.getDocumentElement(), OPF_NS, "manifest");
    }

    public Element getOrCreateSpineElement(Document doc) {
        return getOrCreateChild(doc.getDocumentElement(), OPF_NS, "spine");
    }

    private Element upsertMetaElement(Document doc, String name, String content) {
        var metadata = getOrCreateMetadataElement(doc);

        var existingElement = asElementStream(metadata.getElementsByTagName("meta"))
                .filter(element -> name.equals(element.getAttribute("name")))
                .findFirst();

        if (existingElement.isPresent()) {
            existingElement.get().setAttribute("content", content);
            return existingElement.get();
        }

        // We couldn't find any meta element so we can create it.
        Element element = doc.createElement("meta");
        element.setAttribute("name", name);
        element.setAttribute("content", content);
        metadata.appendChild(element);
        return element;
    }

    private boolean replaceElementText(Document doc, Element parent, String tagName, String namespaceURI, String newValue, boolean restoreMode) {
        NodeList nodes = parent.getElementsByTagNameNS(namespaceURI, tagName);
        String currentValue = null;
        if (nodes.getLength() > 0) {
            currentValue = nodes.item(0).getTextContent();
        }

        boolean changed = !Objects.equals(currentValue, newValue);

        for (int i = nodes.getLength() - 1; i >= 0; i--) {
            parent.removeChild(nodes.item(i));
        }

        if (newValue != null) {
            Element newElem = doc.createElementNS(namespaceURI, tagName);
            newElem.setPrefix("dc");
            newElem.setTextContent(newValue);
            parent.appendChild(newElem);
        } else if (restoreMode) {
            changed = true;
        }

        return changed;
    }

    @Override
    public void replaceCoverImageFromBytes(File epubFile, byte[] contents) {
        if (!shouldSaveMetadataToFile(epubFile)) {
            return;
        }

        Path tempDir = null;
        try {
            tempDir = Files.createTempDirectory("epub_cover_" + UUID.randomUUID());

            archiveService.extractToDirectory(epubFile.toPath(), tempDir);

            Path opfPath = findOpfPath(tempDir);

            DocumentBuilder builder = SecureXmlUtils.createSecureDocumentBuilder(true);
            Document opfDoc = builder.parse(opfPath.toFile());

            applyCoverImageToEpub(tempDir, opfDoc, contents);

            removeEmptyTextNodes(opfDoc);
            organizePackageElements(opfDoc);
            Transformer transformer = TransformerFactory.newInstance().newTransformer();
            transformer.setOutputProperty(OutputKeys.INDENT, "yes");
            transformer.setOutputProperty(OutputKeys.ENCODING, "UTF-8");
            transformer.transform(new DOMSource(opfDoc), new StreamResult(opfPath.toFile()));

            File tempEpub = new File(epubFile.getParentFile(), epubFile.getName() + ".tmp");
            EpubContentWriter.createEpubFromDirectory(tempDir, tempEpub.toPath());

            if (!epubFile.delete()) throw new IOException("Could not delete original EPUB");
            if (!tempEpub.renameTo(epubFile)) throw new IOException("Could not rename temp EPUB");

            log.info("Cover image updated in EPUB: {}", epubFile.getName());

        } catch (Exception e) {
            log.warn("Failed to update EPUB cover image: {}", e.getMessage(), e);
        } finally {
            if (tempDir != null) {
                deleteDirectoryRecursively(tempDir);
            }
        }
    }

    @Override
    public BookFileType getSupportedBookType() {
        return BookFileType.EPUB;
    }

    private String generateCoverId(Document doc, Path dir, String extension) {
        // Generate an ID / file combination that does not exist yet.
        var ids = getDocumentIds(doc);
        String coverId = "cover";
        while(ids.contains(coverId) || Files.exists(dir.resolve(coverId + extension))) {
            coverId = "cover-" + UUID.randomUUID().toString();
        }
        return coverId;
    }

    private Path getManifestItemPath(Path tempDir, Path opfDir, Element element) throws IOException {
        String href = element.getAttribute("href");

        // Technically, epub specification only refers to `href` as supporting percent-encoding.
        // Unfortunately, the Java URLDecoder.decode method will also do `+` -> space decoding.
        // To work around this, we can replace `+` with the percent-encoded version of a plus.
        href = href.replaceAll("\\+", "%2b");

        String decodedHref = URLDecoder.decode(href, StandardCharsets.UTF_8);
        if (decodedHref == null || decodedHref.isBlank()) {
            throw new IOException("Manifest item has no href attribute");
        }

        Path filePath = opfDir.resolve(decodedHref).normalize();

        if (!filePath.startsWith(tempDir)) {
            throw new IOException("Manifest item file may not be outside the epub archive");
        }

        return filePath;
    }

    private List<Element> getManifestItems(Element manifestElement) {
        return asElementList(manifestElement.getElementsByTagNameNS(OPF_NS, "item"));
    }

    private void applyCoverImageToEpub(Path tempDir, Document opfDoc, byte[] coverData) throws IOException {
        String mediaType = MimeDetector.detect(new ByteArrayInputStream(coverData));
        String extension = MimeDetector.getExtension(mediaType);

        Element metadataElement = getOrCreateMetadataElement(opfDoc);
        Element manifestElement = getOrCreateManifestElement(opfDoc);
        Element existingCoverItem = null;

        // First, try to find cover via metadata reference (EPUB 3 style)
        String coverItemId = getMetaContentByName(metadataElement, "cover");
        if (coverItemId != null && !coverItemId.isBlank()) {
            // Find the item with this id
            for (var item : getManifestItems(manifestElement)) {
                if (coverItemId.equals(item.getAttribute("id"))) {
                    existingCoverItem = item;
                    break;
                }
            }
        }

        // If not found, try looking for properties="cover-image" (EPUB 3)
        if (existingCoverItem == null) {
            for (var item : getManifestItems(manifestElement)) {
                String properties = item.getAttribute("properties");
                if (properties.contains("cover-image")) {
                    existingCoverItem = item;
                    break;
                }
            }
        }

        // If still not found, try common id values (EPUB 2 fallback)
        if (existingCoverItem == null) {
            for (var item : getManifestItems(manifestElement)) {
                String itemId = item.getAttribute("id");
                if ("cover-image".equals(itemId) || "cover".equals(itemId) || "coverimg".equals(itemId)) {
                    existingCoverItem = item;
                    break;
                }
            }
        }

        Path opfPath;
        try {
            opfPath = findOpfPath(tempDir);
        } catch (ParserConfigurationException | SAXException e) {
            throw new IOException("Failed to parse container.xml to locate OPF path", e);
        }

        if (existingCoverItem != null) {
            String existingMediaType = existingCoverItem.getAttribute("media-type");
            if (!existingMediaType.equals(mediaType)) {
                // If the existing cover item exists but has a different media type we can't
                // use it.  However, because it's _possible_ that the cover MAY be used elsewhere
                // in the epub (such as referenced in HTML) we cannot delete the manifest item
                // or the file.  All we can do is discard it as the existing cover manifest item,
                // and treat the epub as if it has no cover, and place a new cover manifest item.
                existingCoverItem = null;
            }
        }

        Path opfDir = opfPath.getParent();

        if (existingCoverItem != null) {
            try {
                getManifestItemPath(tempDir, opfDir, existingCoverItem);
            } catch (IOException e) {
                log.warn("Invalid cover for epub, ignoring", e);
                existingCoverItem = null;
            }
        }

        if (existingCoverItem == null) {
            // If there is no existing cover item, we should create one.
            String coverId = generateCoverId(opfDoc, opfDir, extension);

            existingCoverItem = opfDoc.createElementNS(OPF_NS, "item");
            existingCoverItem.setAttribute("id", coverId);
            existingCoverItem.setAttribute("media-type", mediaType);
            existingCoverItem.setAttribute("href", coverId + extension);

            // Add the item and set the
            manifestElement.appendChild(existingCoverItem);
            upsertMetaElement(opfDoc, "cover", coverId);
        }

        // Remove all item's epub3 `properties` containing `cover-image`.
        for (var item : getManifestItems(manifestElement)) {
            // Remember: the `properties` attribute is a space delimited list,
            // so we can't clear it entirely.
            String properties = Arrays.stream(
                        item.getAttribute("properties")
                                .trim()
                                .split("\\s+")
                    )
                    .filter(s -> !"cover-image".equals(s))
                    .collect(Collectors.joining(" "));

            if (properties.isBlank()) {
                item.removeAttribute("properties");
            } else {
                item.setAttribute("properties", properties);
            }
        }

        if (isEpub3(opfDoc)) {
            // Add epub3 properties cover-image back to the target cover item.
            String properties = existingCoverItem.getAttribute("properties")
                    .trim();

            if (properties.isBlank()) {
                properties = "cover-image";
            } else {
                properties += " cover-image";
            }

            existingCoverItem.setAttribute("properties", properties);
        }

        Path coverFilePath = getManifestItemPath(tempDir, opfDir, existingCoverItem);

        Files.createDirectories(coverFilePath.getParent());
        Files.write(coverFilePath, coverData);
    }

    private Path findOpfPath(Path tempDir) throws IOException, ParserConfigurationException, SAXException {
        return EpubContentReader.findOPFInExtractedEpub(tempDir);
    }

    private Set<String> getDocumentIds(Document doc) {
        return asElementStream(doc.getElementsByTagName("*"))
                .map(e -> e.getAttribute("id"))
                .filter(id -> !id.isBlank())
                .collect(Collectors.toSet());
    }

    private void removeInvalidMetaRefines(Element metadataElement, Document doc) {
        // In an ideal world we could set the `validating` flag or
        // otherwise set the `isId` attribute tag correctly for `id`
        // but because we cannot, we can't use `getElementById()` on
        // the document.  With that in mind, we area going to read all
        // tags, check if they have an `id`, and store that in a `Set`
        var ids = getDocumentIds(doc);

        var invalidMetas = asElementStream(metadataElement.getElementsByTagNameNS("*", "meta"))
                // If this meta doesn't have `refines` or it's empty then
                // we skip processing as that means they do not have a
                // relationship with another specific element.
                .filter(e -> !e.getAttribute("refines").isBlank())
                // If the `refines` is a path-relative URL string it's possibly valid - but
                //
                // we cannot easily confirm it as valid here.  We only know about the contents
                // of the current OPF and are not parsing the various pages.
                //
                // For now, we can skip it.
                .filter(e -> e.getAttribute("refines").startsWith("#"))
                .filter(e -> !ids.contains(e.getAttribute("refines").substring(1)))
                .toList();

        for (var meta : invalidMetas) {
            metadataElement.removeChild(meta);
        }
    }

    private void removeMetaByRefines(Element metadataElement, String refinesID) {
        for (var meta : getMetaElementsByRefines(metadataElement, refinesID)) {
            metadataElement.removeChild(meta);
        }
    }

    private void removeMetaByRefines(Element metadataElement, Element refinedElement) {
        String refinesID = refinedElement.getAttribute("id");

        if (refinesID.isBlank()) {
            return;
        }

        removeMetaByRefines(metadataElement, refinesID);
    }

    private void removeIdentifierByUrn(Element metadataElement, String urnScheme) {
        String urnPrefix = "urn:" + urnScheme.toLowerCase() + ":";
        String oldPrefix = urnScheme.toLowerCase() + ":";

        var targetElements = asElementStream(metadataElement.getElementsByTagNameNS("*", "identifier"))
                .filter(e -> {
                    String content = e.getTextContent().trim().toLowerCase();
                    return content.startsWith(urnPrefix) || content.startsWith(oldPrefix);
                })
                .toList();

        for (var idElement : targetElements) {
            metadataElement.removeChild(idElement);
        }
    }

    private Element createIdentifierElement(Document doc, String scheme, String value) {
        Element id = doc.createElementNS(DC_NS, "identifier");
        id.setPrefix("dc");
        id.setTextContent("urn:" + scheme.toLowerCase() + ":" + value);
        return id;
    }

    private void removeElementsByTagNameNS(Element parent, String namespaceURI, String localName) {
        NodeList nodes = parent.getElementsByTagNameNS(namespaceURI, localName);
        for (int i = nodes.getLength() - 1; i >= 0; i--) {
            parent.removeChild(nodes.item(i));
        }
    }

    private void removeCreatorsByRole(Element metadataElement, String role) {
        for (var creatorElement : asElementList(metadataElement.getElementsByTagNameNS("*", "creator"))) {
            String id = creatorElement.getAttribute("id");
            String creatorRole = creatorElement.getAttributeNS(OPF_NS, "role");
            if (StringUtils.isNotBlank(id) && StringUtils.isBlank(creatorRole)) {
                // Finds any matching role meta tags for this creator ID
                Element meta = getMetaElementByFilter(metadataElement, el -> ("role".equals(el.getAttribute("property")) && "#".concat(id).equals(el.getAttribute("refines"))));
                if (meta != null) {
                    creatorRole = meta.hasAttribute("content") ? meta.getAttribute("content").trim() : meta.getTextContent().trim();
                }
            }

            if (role.equalsIgnoreCase(creatorRole)) {
                metadataElement.removeChild(creatorElement);
                if (StringUtils.isNotBlank(id)) {
                    removeMetaByRefines(metadataElement, id);
                }
            }
        }
    }

    private Element createCreatorElement(Document doc, Element metadataElement, String fullName, String fileAs, String role) {
        Element creator = doc.createElementNS(DC_NS, "creator");
        creator.setPrefix("dc");
        creator.setTextContent(fullName);

        boolean isEpub3 = isEpub3(doc);

        if (isEpub3) {
            // EPUB3: use <meta refines="#id"> elements instead of opf: attributes
            String creatorId = "creator-" + UUID.randomUUID().toString().substring(0, 8);
            creator.setAttribute("id", creatorId);

            if (fileAs != null) {
                Element fileAsMeta = doc.createElementNS(OPF_NS, "meta");
                fileAsMeta.setPrefix("opf");
                fileAsMeta.setAttribute("refines", "#" + creatorId);
                fileAsMeta.setAttribute("property", "file-as");
                fileAsMeta.setTextContent(fileAs);
                metadataElement.appendChild(fileAsMeta);
            }
            if (role != null) {
                Element roleMeta = doc.createElementNS(OPF_NS, "meta");
                roleMeta.setPrefix("opf");
                roleMeta.setAttribute("refines", "#" + creatorId);
                roleMeta.setAttribute("property", "role");
                roleMeta.setAttribute("scheme", "marc:relators");
                roleMeta.setTextContent(role);
                metadataElement.appendChild(roleMeta);
            }
        } else {
            // EPUB2: use opf: attributes directly on dc:creator
            if (fileAs != null) {
                creator.setAttributeNS(OPF_NS, "opf:file-as", fileAs);
            }
            if (role != null) {
                creator.setAttributeNS(OPF_NS, "opf:role", role);
            }
        }
        return creator;
    }

    private Element createSubjectElement(Document doc, String subject) {
        Element subj = doc.createElementNS(DC_NS, "subject");
        subj.setPrefix("dc");
        subj.setTextContent(subject);
        return subj;
    }

    private Stream<Element> getMetaElementsStream(Element metadataElement) {
        return asElementStream(metadataElement.getElementsByTagNameNS("*", "meta"));
    }

    private List<Element> getMetaElementsByFilter(Element metadataElement, Predicate<Element> filter) {
        return getMetaElementsStream(metadataElement)
                .filter(filter)
                .toList();
    }

    private Element getMetaElementByFilter(Element metadataElement, Predicate<Element> filter) {
        return getMetaElementsStream(metadataElement)
                .filter(filter)
                .findFirst()
                .orElse(null);
    }

    private List<Element> getMetaElementsByRefines(Element metadataElement, String refinesID) {
        String refines = "#".concat(refinesID);
        return getMetaElementsByFilter(metadataElement, e -> refines.equals(e.getAttribute("refines")));
    }

    private List<Element> getMetaElementsByRefines(Element metadataElement, Element refinedElement) {
        var refinesId = refinedElement.getAttribute("id");
        if (refinesId.isBlank()) {
            return List.of();
        }

        return getMetaElementsByRefines(metadataElement, refinesId);
    }

    private String getMetaContentByName(Element metadataElement, String name) {
        Element meta = getMetaElementByFilter(metadataElement, el -> name.equals(el.getAttribute("name")));
        if (meta != null) {
            return meta.getAttribute("content");
        }
        return null;
    }

    private void deleteDirectoryRecursively(Path dir) {
        try (var pathStream = Files.walk(dir)) {
            pathStream
                    .sorted(Comparator.reverseOrder())
                    .forEach(path -> {
                        try {
                            Files.delete(path);
                        } catch (IOException e) {
                            log.warn("Failed to delete temp file/directory: {}", path, e);
                        }
                    });
        } catch (IOException e) {
            log.warn("Failed to clean up temporary directory: {}", dir, e);
        }
    }

    public boolean shouldSaveMetadataToFile(File epubFile) {
        MetadataPersistenceSettings.SaveToOriginalFile settings = appSettingService.getAppSettings().getMetadataPersistenceSettings().getSaveToOriginalFile();

        MetadataPersistenceSettings.FormatSettings epubSettings = settings.getEpub();
        if (epubSettings == null || !epubSettings.isEnabled()) {
            log.debug("EPUB metadata writing is disabled. Skipping: {}", epubFile.getName());
            return false;
        }

        long fileSizeInMb = epubFile.length() / (1024 * 1024);
        if (fileSizeInMb > epubSettings.getMaxFileSizeInMb()) {
            log.info("EPUB file {} ({} MB) exceeds max size limit ({} MB). Skipping metadata write.", epubFile.getName(), fileSizeInMb, epubSettings.getMaxFileSizeInMb());
            return false;
        }

        return true;
    }

    private void removeEmptyTextNodes(Document doc) {
        try {
            XPath xpath = XPathFactory.newInstance().newXPath();
            NodeList emptyTextNodes = (NodeList) xpath.evaluate("//text()[normalize-space(.)='']", doc, XPathConstants.NODESET);

            for (int i = 0; i < emptyTextNodes.getLength(); i++) {
                Node emptyTextNode = emptyTextNodes.item(i);
                emptyTextNode.getParentNode().removeChild(emptyTextNode);
            }
        } catch (Exception e) {
            log.warn("Failed to remove empty text nodes", e);
        }
    }

    private boolean isEpub3(Document doc) {
        String version = doc.getDocumentElement().getAttribute("version");
        return version != null && version.trim().startsWith("3");
    }

    private boolean hasBookloreMetadataChanges(Element metadataElement, BookMetadataEntity metadata) {
        Map<String, String> existing = new TreeMap<>();
        for (var meta : getMetaElementsByFilter(metadataElement, this::isBookloreMetadata)) {
            String property = meta.getAttribute("property");
            String name = meta.getAttribute("name");
            String key = property.startsWith("booklore:") ? property : (name.startsWith("booklore:") ? name : null);

            String value = meta.getAttribute("content").isEmpty() ? meta.getTextContent() : meta.getAttribute("content");
            if (!isEffectivelyZeroOrBlank(value)) {
                existing.put(key, value);
            }
        }

        Map<String, String> expected = new TreeMap<>();
        if (StringUtils.isNotBlank(metadata.getSubtitle())) {
            expected.put("booklore:subtitle", metadata.getSubtitle());
        }
        if (metadata.getPageCount() != null && metadata.getPageCount() > 0) {
            expected.put("booklore:page_count", String.valueOf(metadata.getPageCount()));
        }
        if (metadata.getSeriesTotal() != null && metadata.getSeriesTotal() > 0) {
            expected.put("booklore:series_total", String.valueOf(metadata.getSeriesTotal()));
        }
        if (metadata.getAmazonRating() != null && metadata.getAmazonRating() > 0) {
            expected.put("booklore:amazon_rating", String.valueOf(metadata.getAmazonRating()));
        }
        if (metadata.getAmazonReviewCount() != null && metadata.getAmazonReviewCount() > 0) {
            expected.put("booklore:amazon_review_count", String.valueOf(metadata.getAmazonReviewCount()));
        }
        if (metadata.getGoodreadsRating() != null && metadata.getGoodreadsRating() > 0) {
            expected.put("booklore:goodreads_rating", String.valueOf(metadata.getGoodreadsRating()));
        }
        if (metadata.getGoodreadsReviewCount() != null && metadata.getGoodreadsReviewCount() > 0) {
            expected.put("booklore:goodreads_review_count", String.valueOf(metadata.getGoodreadsReviewCount()));
        }
        if (metadata.getHardcoverRating() != null && metadata.getHardcoverRating() > 0) {
            expected.put("booklore:hardcover_rating", String.valueOf(metadata.getHardcoverRating()));
        }
        if (metadata.getHardcoverReviewCount() != null && metadata.getHardcoverReviewCount() > 0) {
            expected.put("booklore:hardcover_review_count", String.valueOf(metadata.getHardcoverReviewCount()));
        }
        if (metadata.getLubimyczytacRating() != null && metadata.getLubimyczytacRating() > 0) {
            expected.put("booklore:lubimyczytac_rating", String.valueOf(metadata.getLubimyczytacRating()));
        }
        if (metadata.getRanobedbRating() != null && metadata.getRanobedbRating() > 0) {
            expected.put("booklore:ranobedb_rating", String.valueOf(metadata.getRanobedbRating()));
        }
        if (metadata.getApplebooksRating() != null && metadata.getApplebooksRating() > 0) {
            expected.put("booklore:applebooks_rating", String.valueOf(metadata.getApplebooksRating()));
        }
        if (metadata.getApplebooksReviewCount() != null && metadata.getApplebooksReviewCount() > 0) {
            expected.put("booklore:applebooks_review_count", String.valueOf(metadata.getApplebooksReviewCount()));
        }
        if (metadata.getMoods() != null && !metadata.getMoods().isEmpty()) {
            String moodsJson = "[" + metadata.getMoods().stream()
                .map(mood -> "\"" + mood.getName().replace("\"", "\\\"") + "\"")
                .sorted()
                .collect(Collectors.joining(", ")) + "]";
            expected.put("booklore:moods", moodsJson);
        }
        if (metadata.getTags() != null && !metadata.getTags().isEmpty()) {
            String tagsJson = "[" + metadata.getTags().stream()
                .map(tag -> "\"" + tag.getName().replace("\"", "\\\"") + "\"")
                .sorted()
                .collect(Collectors.joining(", ")) + "]";
            expected.put("booklore:tags", tagsJson);
        }
        if (metadata.getAgeRating() != null) {
            expected.put("booklore:age_rating", String.valueOf(metadata.getAgeRating()));
        }
        if (StringUtils.isNotBlank(metadata.getContentRating())) {
            expected.put("booklore:content_rating", metadata.getContentRating());
        }

        return !existing.equals(expected);
    }

    private static boolean isEffectivelyZeroOrBlank(String value) {
        if (value == null || value.isBlank()) return true;
        try {
            return Double.parseDouble(value) <= 0;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private boolean isBookloreMetadata(Element meta) {
        String property = meta.getAttribute("property");
        String name = meta.getAttribute("name");

        return property.startsWith("booklore:") || name.startsWith("booklore:");
    }

    private void removeAllBookloreMetadata(Element metadataElement) {
        for (var meta : getMetaElementsByFilter(metadataElement, this::isBookloreMetadata)) {
            metadataElement.removeChild(meta);
        }
    }

    private boolean isBelongsToCollection(Element meta) {
        String property = meta.getAttribute("property");
        return "belongs-to-collection".equals(property) || "collection-type".equals(property) || "group-position".equals(property);
    }

    private void replaceBelongsToCollection(Element metadataElement, Document doc, String seriesName, Float seriesNumber, boolean[] hasChanges) {
        // Remove existing EPUB3 collection metas
        for (var meta : getMetaElementsByFilter(metadataElement, this::isBelongsToCollection)) {
            String id = meta.getAttribute("id");

            if (meta.getParentNode() != null) {
                meta.getParentNode().removeChild(meta);
            }

            if (StringUtils.isNotBlank(id)) {
                removeMetaByRefines(metadataElement, id);
            }
        }

        // Also remove EPUB2-style series metas
        for (var meta : getMetaElementsByFilter(metadataElement, this::isCalibreSeriesMeta)) {
            metadataElement.removeChild(meta);
        }

        if (StringUtils.isNotBlank(seriesName)) {
            if (isEpub3(doc)) {
                // EPUB3: use belongs-to-collection with refines
                String collectionId = "collection-" + UUID.randomUUID().toString().substring(0, 8);

                Element collectionMeta = doc.createElementNS(OPF_NS, "meta");
                collectionMeta.setPrefix("opf");
                collectionMeta.setAttribute("id", collectionId);
                collectionMeta.setAttribute("property", "belongs-to-collection");
                collectionMeta.setTextContent(seriesName);
                metadataElement.appendChild(collectionMeta);

                Element typeMeta = doc.createElementNS(OPF_NS, "meta");
                typeMeta.setPrefix("opf");
                typeMeta.setAttribute("property", "collection-type");
                typeMeta.setAttribute("refines", "#" + collectionId);
                typeMeta.setTextContent("series");
                metadataElement.appendChild(typeMeta);

                if (seriesNumber != null && seriesNumber > 0) {
                    Element positionMeta = doc.createElementNS(OPF_NS, "meta");
                    positionMeta.setPrefix("opf");
                    positionMeta.setAttribute("property", "group-position");
                    positionMeta.setAttribute("refines", "#" + collectionId);
                    if (seriesNumber % 1.0f == 0) {
                        positionMeta.setTextContent(String.format("%.0f", seriesNumber));
                    } else {
                        positionMeta.setTextContent(String.valueOf(seriesNumber));
                    }
                    metadataElement.appendChild(positionMeta);
                }
            } else {
                // EPUB2: use calibre:series convention (widely supported by e-readers)
                Element seriesMeta = doc.createElementNS(doc.getDocumentElement().getNamespaceURI(), "meta");
                seriesMeta.setAttribute("name", "calibre:series");
                seriesMeta.setAttribute("content", seriesName);
                metadataElement.appendChild(seriesMeta);

                if (seriesNumber != null && seriesNumber > 0) {
                    Element indexMeta = doc.createElementNS(doc.getDocumentElement().getNamespaceURI(), "meta");
                    indexMeta.setAttribute("name", "calibre:series_index");
                    if (seriesNumber % 1.0f == 0) {
                        indexMeta.setAttribute("content", String.format("%.0f", seriesNumber));
                    } else {
                        indexMeta.setAttribute("content", String.valueOf(seriesNumber));
                    }
                    metadataElement.appendChild(indexMeta);
                }
            }
            
            hasChanges[0] = true;
        }
    }

    private boolean isMetaElementRefineTitleType(Element refinementElement, String titleType) {
        return (
                "title-type".equals(refinementElement.getAttribute("property"))
                        && refinementElement.getAttribute("scheme").isEmpty()
                        && titleType.equals(refinementElement.getTextContent().trim())
        );
    }

    private boolean hasTitleRefineType(Element metadataElement, Element titleElement, String titleType) {
        return getMetaElementsByRefines(metadataElement, titleElement)
                .stream()
                .anyMatch(r -> isMetaElementRefineTitleType(r, titleType));
    }

    private List<Element> getTitleElements(Element metadataElement, String titleType) {
        return asElementStream(metadataElement.getElementsByTagNameNS(DC_NS, "title"))
                .filter(
                        e -> hasTitleRefineType(metadataElement, e, titleType)
                )
                .toList();
    }

    private List<Element> findEpub3Titles(Element metadataElement, String titleType) {
        List<Element> titleElements = getTitleElements(metadataElement, titleType);

        // If there are no elements and we're looking up the 'main' title...
        if (titleElements.isEmpty() && "main".equals(titleType)) {
            // ...Then we can find the first title per the epub 3.3 spec - 5.5.3.1.2:
            //     The first dc:title element in document order is the main title of the
            //     EPUB publication (i.e., the primary one reading systems present to users).
            // https://www.w3.org/TR/epub-33/#sec-opf-dctitle
            titleElements = asElementStream(metadataElement.getElementsByTagNameNS(DC_NS, "title"))
                    .findFirst()
                    .map(List::of)
                    .orElse(titleElements);
        }

        return titleElements;
    }

    private boolean removeTitle(Element metadataElement, String titleType) {
        var titleElements = findEpub3Titles(metadataElement, titleType);

        boolean hasChanges = false;

        for (var e : titleElements) {
            if (!e.getAttribute("id").isBlank()) {
                removeMetaByRefines(metadataElement, e.getAttribute("id"));
            }

            metadataElement.removeChild(e);
            hasChanges = true;
        }

        return hasChanges;
    }

    private boolean replaceEpub3Title(Element metadataElement, Document doc, String titleType, String value) {
        if (value == null) {
            return removeTitle(metadataElement, titleType);
        }

        List<Element> possibleTitleElements = findEpub3Titles(metadataElement, titleType);

        // Retain the title only if it's an exact match.
        Element titleElement = possibleTitleElements.stream()
                .filter(e -> value.equals(e.getTextContent().trim()))
                .findFirst()
                .orElse(null);

        boolean hasChanges = false;

        String titleId = titleType + "-" + UUID.randomUUID().toString().substring(0, 8);

        // If we have any possible title elements + they are not the actual title element
        // we need to remove them and any related refinements.
        for (var possibleTitleElement : possibleTitleElements) {
            if (titleElement != null && titleElement.equals(possibleTitleElement)) {
                continue;
            }

            removeMetaByRefines(metadataElement, possibleTitleElement);
            metadataElement.removeChild(possibleTitleElement);

            hasChanges = true;
        }

        if (titleElement == null) {
            titleElement = doc.createElementNS(DC_NS, "title");
            titleElement.setPrefix("dc");
            titleElement.setAttribute("id", titleId);
            titleElement.setTextContent(value);
            metadataElement.appendChild(titleElement);

            hasChanges = true;
        } else {
            // If we get to this point, the title element is as expected,
            // as it has the same text content.
            //
            // However, if it's missing an ID we can't add any refinements
            // so we need to add them here.
            if (titleElement.getAttribute("id").isBlank()) {
                titleElement.setAttribute("id", titleId);

                hasChanges = true;
            } else {
                titleId = titleElement.getAttribute("id");
            }
        }

        // There can only be 0 or 1 title-type.
        // https://www.w3.org/TR/epub-33/#sec-title-type
        Element refinementElement = getMetaElementsByRefines(metadataElement, titleElement)
                .stream()
                .filter(e -> "title-type".equals(e.getAttribute("property")))
                .findFirst()
                .orElse(null);

        // If an existing refinement type exists but it isn't the right kind, remove it.
        if (refinementElement != null && !isMetaElementRefineTitleType(refinementElement, titleType)) {
            metadataElement.removeChild(refinementElement);
            refinementElement = null;

            hasChanges = true;
        }

        // If a refinement for this title type does not exist, create it.
        if (refinementElement == null) {
            refinementElement = doc.createElementNS(OPF_NS, "meta");
            refinementElement.setPrefix("opf");
            refinementElement.setAttribute("refines", "#" + titleId);
            refinementElement.setAttribute("property", "title-type");
            refinementElement.setTextContent(titleType);
            metadataElement.appendChild(refinementElement);

            hasChanges = true;
        }

        return hasChanges;
    }

    private void addBookloreMetadata(Element metadataElement, Document doc, BookMetadataEntity metadata) {
        boolean epub3 = isEpub3(doc);

        if (epub3) {
            Element packageElement = doc.getDocumentElement();
            String existingPrefix = packageElement.getAttribute("prefix");
            String bookloreNamespace = "booklore: http://booklore.org/metadata/1.0/";

            if (!existingPrefix.contains("booklore:")) {
                if (existingPrefix.isEmpty()) {
                    packageElement.setAttribute("prefix", bookloreNamespace);
                } else {
                    packageElement.setAttribute("prefix", existingPrefix.trim() + " " + bookloreNamespace);
                }
            }
        }
        
        removeAllBookloreMetadata(metadataElement);
        
        if (StringUtils.isNotBlank(metadata.getSubtitle())) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "subtitle", metadata.getSubtitle(), epub3));
        }
        
        if (metadata.getPageCount() != null && metadata.getPageCount() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "page_count", String.valueOf(metadata.getPageCount()), epub3));
        }
        
        if (metadata.getSeriesTotal() != null && metadata.getSeriesTotal() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "series_total", String.valueOf(metadata.getSeriesTotal()), epub3));
        }
        
        if (metadata.getAmazonRating() != null && metadata.getAmazonRating() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "amazon_rating", String.valueOf(metadata.getAmazonRating()), epub3));
        }
        
        if (metadata.getAmazonReviewCount() != null && metadata.getAmazonReviewCount() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "amazon_review_count", String.valueOf(metadata.getAmazonReviewCount()), epub3));
        }
        
        if (metadata.getGoodreadsRating() != null && metadata.getGoodreadsRating() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "goodreads_rating", String.valueOf(metadata.getGoodreadsRating()), epub3));
        }
        
        if (metadata.getGoodreadsReviewCount() != null && metadata.getGoodreadsReviewCount() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "goodreads_review_count", String.valueOf(metadata.getGoodreadsReviewCount()), epub3));
        }
        
        if (metadata.getHardcoverRating() != null && metadata.getHardcoverRating() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "hardcover_rating", String.valueOf(metadata.getHardcoverRating()), epub3));
        }
        
        if (metadata.getHardcoverReviewCount() != null && metadata.getHardcoverReviewCount() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "hardcover_review_count", String.valueOf(metadata.getHardcoverReviewCount()), epub3));
        }
        
        if (metadata.getLubimyczytacRating() != null && metadata.getLubimyczytacRating() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "lubimyczytac_rating", String.valueOf(metadata.getLubimyczytacRating()), epub3));
        }
        
        if (metadata.getRanobedbRating() != null && metadata.getRanobedbRating() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "ranobedb_rating", String.valueOf(metadata.getRanobedbRating()), epub3));
        }

        if (metadata.getApplebooksReviewCount() != null && metadata.getApplebooksReviewCount() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "applebooks_review_count", String.valueOf(metadata.getApplebooksReviewCount()), epub3));
        }

        if (metadata.getApplebooksRating() != null && metadata.getApplebooksRating() > 0) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "applebooks_rating", String.valueOf(metadata.getApplebooksRating()), epub3));
        }

        if (metadata.getMoods() != null && !metadata.getMoods().isEmpty()) {
            String moodsJson = "[" + metadata.getMoods().stream()
                .map(mood -> "\"" + mood.getName().replace("\"", "\\\"") + "\"")
                .sorted()
                .collect(Collectors.joining(", ")) + "]";
            metadataElement.appendChild(createBookloreMetaElement(doc, "moods", moodsJson, epub3));
        }

        if (metadata.getTags() != null && !metadata.getTags().isEmpty()) {
            String tagsJson = "[" + metadata.getTags().stream()
                .map(tag -> "\"" + tag.getName().replace("\"", "\\\"") + "\"")
                .sorted()
                .collect(Collectors.joining(", ")) + "]";
            metadataElement.appendChild(createBookloreMetaElement(doc, "tags", tagsJson, epub3));
        }

        if (metadata.getAgeRating() != null) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "age_rating", String.valueOf(metadata.getAgeRating()), epub3));
        }

        if (StringUtils.isNotBlank(metadata.getContentRating())) {
            metadataElement.appendChild(createBookloreMetaElement(doc, "content_rating", metadata.getContentRating(), epub3));
        }
    }

    private Element createBookloreMetaElement(Document doc, String property, String value, boolean epub3) {
        if (epub3) {
            Element meta = doc.createElementNS(OPF_NS, "meta");
            meta.setPrefix("opf");
            meta.setAttribute("property", "booklore:" + property);
            meta.setTextContent(value);
            return meta;
        } else {
            // EPUB2: use name/content attribute form
            Element meta = doc.createElementNS(doc.getDocumentElement().getNamespaceURI(), "meta");
            meta.setAttribute("name", "booklore:" + property);
            meta.setAttribute("content", value);
            return meta;
        }
    }

    private boolean isCalibreSeriesMeta(Element meta) {
        String name = meta.getAttribute("name");
        return "calibre:series".equals(name) || "calibre:series_index".equals(name);
    }

    private void cleanupCalibreArtifacts(Element metadataElement, Document doc) {
        Element packageElement = doc.getDocumentElement();
        if (packageElement.hasAttribute("prefix")) {
            String prefix = packageElement.getAttribute("prefix");
            if (prefix.contains("calibre:")) {
                prefix = CALIBRE_PREFIX_PATTERN.matcher(prefix).replaceAll("").trim();
                if (prefix.isEmpty()) {
                    packageElement.removeAttribute("prefix");
                } else {
                    packageElement.setAttribute("prefix", prefix);
                }
            }
        }
        
        if (metadataElement.hasAttribute("xmlns:calibre")) {
            metadataElement.removeAttribute("xmlns:calibre");
        }

        for (var idElement : asElementList(metadataElement.getElementsByTagNameNS(DC_NS, "identifier"))) {
            String content = idElement.getTextContent().trim().toLowerCase();
            if (content.startsWith("calibre:") || content.startsWith("urn:calibre:")) {
                metadataElement.removeChild(idElement);
            }
        }

        for (var contributor : asElementList(metadataElement.getElementsByTagNameNS(DC_NS, "contributor"))) {
            String text = contributor.getTextContent().toLowerCase();
            if (text.contains("calibre")) {
                String id = contributor.getAttribute("id");
                metadataElement.removeChild(contributor);
                if (StringUtils.isNotBlank(id)) {
                    removeMetaByRefines(metadataElement, id);
                }
            }
        }

        for (var meta : asElementList(metadataElement.getElementsByTagNameNS("*", "meta"))) {
            String property = meta.getAttribute("property");
            String name = meta.getAttribute("name");

            boolean isCalibreSeries = !isEpub3(doc) && isCalibreSeriesMeta(meta);
            if (!isCalibreSeries && (property.startsWith("calibre:") || name.startsWith("calibre:"))) {
                metadataElement.removeChild(meta);
            }
        }
    }

    private void organizePackageElements(Document document) {
        // Per the epubcheck dtd:
        // <package> must have as children elements, in this order:
        //     <metadata>, <manifest>, and <spine>, and optionally may
        //     include <tours> and/or <guide>, then `<collection>` items.
        Element metadata = getOrCreateMetadataElement(document);
        Element manifest = getOrCreateManifestElement(document);
        Element spine = getOrCreateSpineElement(document);
        Optional<Element> tours = getChild(document.getDocumentElement(), OPF_NS, "tours");
        Optional<Element> guide = getChild(document.getDocumentElement(), OPF_NS, "guide");
        List<Element> collections = getChildren(document.getDocumentElement(), OPF_NS, "collection");

        Element packageElement = document.getDocumentElement();

        packageElement.appendChild(metadata);
        packageElement.appendChild(manifest);
        packageElement.appendChild(spine);
        tours.ifPresent(packageElement::appendChild);
        guide.ifPresent(packageElement::appendChild);
        for (var collection : collections) {
            packageElement.appendChild(collection);
        }
    }

    private void organizeMetadataElements(Element metadataElement) {
        List<Element> identifiers = new ArrayList<>();
        List<Element> titles = new ArrayList<>();
        List<Element> creators = new ArrayList<>();
        List<Element> contributors = new ArrayList<>();
        List<Element> languages = new ArrayList<>();
        List<Element> dates = new ArrayList<>();
        List<Element> publishers = new ArrayList<>();
        List<Element> descriptions = new ArrayList<>();
        List<Element> subjects = new ArrayList<>();
        List<Element> seriesMetas = new ArrayList<>();
        List<Element> bookloreMetas = new ArrayList<>();
        List<Element> modifiedMetas = new ArrayList<>();
        List<Element> otherMetas = new ArrayList<>();

        for (var elem : asElementList(metadataElement.getChildNodes())) {
            String localName = elem.getLocalName();
            String ns = elem.getNamespaceURI();
            
            if (DC_NS.equals(ns)) {
                switch (localName) {
                    case "identifier" -> identifiers.add(elem);
                    case "title" -> titles.add(elem);
                    case "creator" -> creators.add(elem);
                    case "contributor" -> contributors.add(elem);
                    case "language" -> languages.add(elem);
                    case "date" -> dates.add(elem);
                    case "publisher" -> publishers.add(elem);
                    case "description" -> descriptions.add(elem);
                    case "subject" -> subjects.add(elem);
                }
            } else if ("meta".equals(localName)) {
                String property = elem.getAttribute("property");
                String name = elem.getAttribute("name");
                if (property.startsWith("booklore:") || name.startsWith("booklore:")) {
                    bookloreMetas.add(elem);
                } else if (property.equals("dcterms:modified") || property.equals("calibre:timestamp")) {
                    modifiedMetas.add(elem);
                } else if (property.equals("belongs-to-collection") || property.equals("collection-type") || property.equals("group-position")
                        || "calibre:series".equals(name) || "calibre:series_index".equals(name)) {
                    seriesMetas.add(elem);
                } else {
                    otherMetas.add(elem);
                }
            }
        }

        // Sort titles so the `main` title is always first
        // This must be done before we remove everything from the metadata element
        // because of how `hasTitleRefineType` reads off of the metadata element.
        titles.sort(
                Comparator.comparing(
                        title -> !hasTitleRefineType(metadataElement, title, "main")
                )
        );

        while (metadataElement.hasChildNodes()) {
            metadataElement.removeChild(metadataElement.getFirstChild());
        }

        identifiers.forEach(metadataElement::appendChild);
        titles.forEach(metadataElement::appendChild);
        creators.forEach(metadataElement::appendChild);
        contributors.forEach(metadataElement::appendChild);
        languages.forEach(metadataElement::appendChild);
        dates.forEach(metadataElement::appendChild);
        publishers.forEach(metadataElement::appendChild);
        descriptions.forEach(metadataElement::appendChild);
        subjects.forEach(metadataElement::appendChild);
        seriesMetas.forEach(metadataElement::appendChild);
        modifiedMetas.forEach(metadataElement::appendChild);
        otherMetas.forEach(metadataElement::appendChild);
        bookloreMetas.forEach(metadataElement::appendChild);
    }
}
