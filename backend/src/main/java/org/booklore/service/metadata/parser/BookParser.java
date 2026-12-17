package org.booklore.service.metadata.parser;

import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.request.FetchMetadataRequest;
import reactor.core.publisher.Flux;

import java.util.List;
import java.util.Optional;

public interface BookParser {
    boolean isEnabled();

    List<BookMetadata> fetchMetadata(Book book, FetchMetadataRequest fetchMetadataRequest);

    default Flux<BookMetadata> fetchMetadataStream(Book book, FetchMetadataRequest fetchMetadataRequest) {
        return Flux.defer(() -> {
            List<BookMetadata> metadata = fetchMetadata(book, fetchMetadataRequest);
            return metadata != null ? Flux.fromIterable(metadata) : Flux.empty();
        });
    }

    BookMetadata fetchTopMetadata(Book book, FetchMetadataRequest fetchMetadataRequest);

    /**
     * Link to a stored book's page on this provider, built from the provider ID saved on the book and
     * from the provider's settings (for example its regional domain). Empty when the book has no ID for
     * this provider, or the provider has no public page to link to.
     */
    default Optional<String> externalUrl(BookMetadata stored) {
        return Optional.empty();
    }
}
