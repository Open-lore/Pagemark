package org.booklore.service.metadata.parser;

import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ParserUtilsTest {

    @Test
    void trimmedOrEmpty_trimsPaddedValues() {
        assertEquals(Optional.of("B000"), ParserUtils.trimmedOrEmpty("  B000 "));
    }

    @Test
    void trimmedOrEmpty_isEmptyForNullAndBlankValues() {
        assertEquals(Optional.empty(), ParserUtils.trimmedOrEmpty(null));
        assertEquals(Optional.empty(), ParserUtils.trimmedOrEmpty(""));
        assertEquals(Optional.empty(), ParserUtils.trimmedOrEmpty("   "));
    }
}
