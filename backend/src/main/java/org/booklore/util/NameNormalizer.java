package org.booklore.util;

import lombok.experimental.UtilityClass;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

@UtilityClass
public class NameNormalizer {

    private static final Pattern LATIN_AND_GREEK_ACCENTS =
            Pattern.compile("(?<=[\\p{IsLatin}\\p{IsGreek}])\\p{InCombiningDiacriticalMarks}+");

    public static String normalize(String name) {
        return name == null ? null : fold(name.strip());
    }

    public static String normalizeOrNull(String name) {
        String normalized = normalize(name);
        return normalized == null || normalized.isEmpty() ? null : normalized;
    }

    public static String fold(String text) {
        String decomposed = Normalizer.normalize(text.toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        String unaccented = LATIN_AND_GREEK_ACCENTS.matcher(decomposed).replaceAll("");
        return Normalizer.normalize(unaccented, Normalizer.Form.NFC)
                .replace("ø", "o")
                .replace("ł", "l")
                .replace("æ", "ae")
                .replace("œ", "oe")
                .replace("ß", "ss")
                .replace("đ", "d")
                .replace("ð", "d")
                .replace("ё", "е")
                .replace("ς", "σ");
    }
}
