package org.booklore.util;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class LoginNormalizerTest {

    @ParameterizedTest
    @CsvSource({
            "'  Admin ', admin",
            "Alex@Example.COM, alex@example.com",
            "José, josé",
            "José, josé",
            "Jose, jose"
    })
    void normalizesALogin(String login, String normalized) {
        assertThat(LoginNormalizer.normalize(login)).isEqualTo(normalized);
    }

    @Test
    void normalizeOrNullTreatsBlankValuesAsNull() {
        assertThat(LoginNormalizer.normalizeOrNull(null)).isNull();
        assertThat(LoginNormalizer.normalizeOrNull("")).isNull();
        assertThat(LoginNormalizer.normalizeOrNull("   ")).isNull();
        assertThat(LoginNormalizer.normalizeOrNull(" Alex@Example.COM ")).isEqualTo("alex@example.com");
    }
}
