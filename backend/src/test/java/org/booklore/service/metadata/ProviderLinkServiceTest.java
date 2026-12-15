package org.booklore.service.metadata;

import org.booklore.model.dto.BookMetadata;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.service.metadata.parser.BookParser;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProviderLinkServiceTest {

    private static final BookMetadata METADATA = BookMetadata.builder().goodreadsId("123").build();

    private static BookParser parser(boolean enabled, String url) {
        BookParser parser = mock(BookParser.class);
        when(parser.externalUrl(METADATA)).thenReturn(Optional.ofNullable(url));
        when(parser.isEnabled()).thenReturn(enabled);
        return parser;
    }

    @Test
    void collectsTheLinkOfEveryEnabledParserThatHasOne() {
        var service = new ProviderLinkService(Map.of(
                MetadataProvider.GoodReads, parser(true, "https://www.goodreads.com/book/show/123"),
                MetadataProvider.Hardcover, parser(true, "https://hardcover.app/books/some-book")));

        Map<MetadataProvider, String> links = service.buildLinks(METADATA);

        assertEquals(Map.of(
                MetadataProvider.GoodReads, "https://www.goodreads.com/book/show/123",
                MetadataProvider.Hardcover, "https://hardcover.app/books/some-book"), links);
    }

    @Test
    void skipsDisabledParsers() {
        var service = new ProviderLinkService(Map.of(
                MetadataProvider.GoodReads, parser(false, "https://www.goodreads.com/book/show/123")));

        assertTrue(service.buildLinks(METADATA).isEmpty());
    }

    @Test
    void doesNotAskForSettingsWhenTheBookHasNoIdForTheProvider() {
        BookParser noLink = parser(true, null);
        var service = new ProviderLinkService(Map.of(MetadataProvider.Amazon, noLink));

        assertTrue(service.buildLinks(METADATA).isEmpty());
        verify(noLink, never()).isEnabled();
    }

    @Test
    void returnsNoLinksWithoutMetadataOrParsers() {
        assertTrue(new ProviderLinkService(Map.of()).buildLinks(METADATA).isEmpty());
        assertTrue(new ProviderLinkService(Map.of(MetadataProvider.GoodReads, mock(BookParser.class))).buildLinks(null).isEmpty());
    }
}
