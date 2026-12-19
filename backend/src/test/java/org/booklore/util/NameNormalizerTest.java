package org.booklore.util;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class NameNormalizerTest {

    @ParameterizedTest
    @CsvSource({
            "'  Frank Herbert ', frank herbert",
            "García Márquez, garcia marquez",
            "José, jose",
            "Việt, viet",
            "Αθήνα, αθηνα",
            "ΟΔΥΣΣΕΥΣ, οδυσσευσ",
            "Jo Nesbø, jo nesbo",
            "Władysław, wladyslaw",
            "Æon, aeon",
            "Cœur, coeur",
            "Strauß, strauss",
            "Đorđe, dorde",
            "Guðmundsson, gudmundsson",
            "Фёдор, федор",
            "Войны, войны",
            "Її, її",
            "ў, ў",
            "バガボンド, バガボンド",
            "किताब, किताब",
            "한국, 한국"
    })
    void normalizesAName(String name, String normalized) {
        assertThat(NameNormalizer.normalize(name)).isEqualTo(normalized);
    }

    @Test
    void aBlankNameNormalizesToNull() {
        assertThat(NameNormalizer.normalizeOrNull("  ")).isNull();
    }

    @Test
    void foldKeepsSurroundingSpaces() {
        assertThat(NameNormalizer.fold(" The Æon ")).isEqualTo(" the aeon ");
    }
}
