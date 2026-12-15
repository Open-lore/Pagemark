package org.booklore.service.metadata;

import lombok.RequiredArgsConstructor;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.service.metadata.parser.BookParser;
import org.springframework.stereotype.Service;

import java.util.EnumMap;
import java.util.Map;

/**
 * Builds links to a book's page on each metadata provider. Each parser knows its own URL format, regional
 * domain and enabled state; this only asks every parser for the link of the stored provider IDs.
 */
@Service
@RequiredArgsConstructor
public class ProviderLinkService {

    private final Map<MetadataProvider, BookParser> parserMap;

    public Map<MetadataProvider, String> buildLinks(BookMetadata metadata) {
        Map<MetadataProvider, String> links = new EnumMap<>(MetadataProvider.class);
        if (metadata == null) {
            return links;
        }

        parserMap.forEach((provider, parser) ->
                parser.externalUrl(metadata)
                        .filter(url -> parser.isEnabled())
                        .ifPresent(url -> links.put(provider, url)));
        return links;
    }
}
