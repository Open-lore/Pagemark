package org.booklore.service.metadata.extractor;

import org.booklore.model.dto.BookMetadata;
import org.junit.jupiter.api.Test;

import java.io.File;

import static org.assertj.core.api.Assertions.assertThat;

class MobiMetadataExtractorTest {

    @Test
    void stripsNullCharactersFromHeaderTitle() {
        File mobi = new File("src/test/resources/mobi/null-chars.mobi");

        BookMetadata metadata = new MobiMetadataExtractor().extractMetadata(mobi);

        assertThat(metadata.getTitle()).isEqualTo("Dune Messiah");
    }
}
