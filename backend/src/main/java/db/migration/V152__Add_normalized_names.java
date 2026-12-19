package db.migration;

import lombok.extern.slf4j.Slf4j;
import org.booklore.util.NameNormalizer;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Slf4j
public class V152__Add_normalized_names extends BaseJavaMigration {

    private static final int BATCH_SIZE = 1000;
    private static final String NORMALIZED_TYPE = "VARCHAR(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";
    private static final String BOOK_NORMALIZED_TYPE = "VARCHAR(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";
    private static final List<String> BOOK_COLUMNS = List.of("series_name", "publisher");

    private static final String DUPLICATE_AUTHOR_LINK_CLAUSE = """
            FROM book_metadata_author_mapping later
            JOIN book_metadata_author_mapping earlier
              ON earlier.book_id = later.book_id
             AND earlier.author_id IN (?, ?)
             AND earlier.sort_order < later.sort_order
            WHERE later.author_id IN (?, ?)
            """;

    private static final List<LookupTable> TABLES = List.of(
            new LookupTable("author", false, "unique_name", "book_metadata_author_mapping", "author_id"),
            new LookupTable("category", true, "name", "book_metadata_category_mapping", "category_id"),
            new LookupTable("mood", true, "name", "book_metadata_mood_mapping", "mood_id"),
            new LookupTable("tag", true, "name", "book_metadata_tag_mapping", "tag_id"),
            new LookupTable("comic_character", true, "name", "comic_metadata_character_mapping", "character_id"),
            new LookupTable("comic_creator", true, "name", "comic_metadata_creator_mapping", "creator_id"),
            new LookupTable("comic_location", true, "name", "comic_metadata_location_mapping", "location_id"),
            new LookupTable("comic_team", true, "name", "comic_metadata_team_mapping", "team_id"));

    @Override
    public void migrate(Context context) {
        JdbcTemplate jdbc = new JdbcTemplate(new SingleConnectionDataSource(context.getConnection(), true));
        for (LookupTable table : TABLES) {
            migrateLookupTable(jdbc, table);
        }
        migrateBookMetadata(jdbc);
    }

    private static void migrateLookupTable(JdbcTemplate jdbc, LookupTable table) {
        String name = table.name();
        jdbc.execute("ALTER TABLE " + name + " ADD COLUMN IF NOT EXISTS normalized_name " + NORMALIZED_TYPE);
        fillNormalizedNamesAndMergeClashes(jdbc, table);
        if (table.notNull()) {
            jdbc.execute("ALTER TABLE " + name + " MODIFY normalized_name " + NORMALIZED_TYPE + " NOT NULL");
        }
        jdbc.execute("ALTER TABLE " + name + " DROP INDEX IF EXISTS " + table.oldUnique());
        jdbc.execute("ALTER TABLE " + name + " ADD UNIQUE INDEX IF NOT EXISTS uq_" + name + "_normalized_name (normalized_name)");
    }

    private static void migrateBookMetadata(JdbcTemplate jdbc) {
        for (String column : BOOK_COLUMNS) {
            jdbc.execute("ALTER TABLE book_metadata ADD COLUMN IF NOT EXISTS normalized_" + column + " " + BOOK_NORMALIZED_TYPE);
        }
        fillBookNormalizedNames(jdbc);
        for (String column : BOOK_COLUMNS) {
            jdbc.execute("CREATE INDEX IF NOT EXISTS idx_book_metadata_normalized_" + column
                    + " ON book_metadata (normalized_" + column + "(768))");
        }
    }

    private static void fillNormalizedNamesAndMergeClashes(JdbcTemplate jdbc, LookupTable table) {
        Map<String, List<Row>> rowsByNormalizedName = new LinkedHashMap<>();
        jdbc.query("SELECT id, name FROM " + table.name() + " ORDER BY id", rs -> {
            String name = rs.getString("name");
            String normalized = NameNormalizer.normalize(name);
            if (normalized != null) {
                rowsByNormalizedName.computeIfAbsent(normalized, k -> new ArrayList<>()).add(new Row(rs.getLong("id"), name));
            }
        });
        for (List<Row> rows : rowsByNormalizedName.values()) {
            Row kept = rows.getFirst();
            for (Row duplicate : rows.subList(1, rows.size())) {
                merge(jdbc, table, duplicate, kept);
            }
        }
        jdbc.batchUpdate(
                "UPDATE " + table.name() + " SET normalized_name = ? WHERE id = ?",
                rowsByNormalizedName.entrySet(),
                BATCH_SIZE,
                (ps, entry) -> {
                    ps.setString(1, entry.getKey());
                    ps.setLong(2, entry.getValue().getFirst().id());
                });
    }

    private static void merge(JdbcTemplate jdbc, LookupTable table, Row duplicate, Row target) {
        log.info("Merging duplicate {} '{}' (id={}) into '{}' (id={})",
                table.name(), duplicate.name(), duplicate.id(), target.name(), target.id());
        switch (table.name()) {
            case "author" -> mergeAuthor(jdbc, duplicate.id(), target.id());
            case "comic_creator" -> mergeComicCreator(jdbc, duplicate.id(), target.id());
            default -> {
                jdbc.update("UPDATE IGNORE " + table.mappingTable() + " SET " + table.mappingColumn() + " = ? WHERE "
                        + table.mappingColumn() + " = ?", target.id(), duplicate.id());
                jdbc.update("DELETE FROM " + table.mappingTable() + " WHERE " + table.mappingColumn() + " = ?", duplicate.id());
            }
        }
        jdbc.update("DELETE FROM " + table.name() + " WHERE id = ?", duplicate.id());
    }

    private static void mergeComicCreator(JdbcTemplate jdbc, long duplicateId, long targetId) {
        jdbc.update("""
                DELETE dup FROM comic_metadata_creator_mapping dup
                JOIN comic_metadata_creator_mapping kept
                  ON kept.book_id = dup.book_id AND kept.role = dup.role
                WHERE dup.creator_id = ? AND kept.creator_id = ?
                """, duplicateId, targetId);
        jdbc.update("UPDATE comic_metadata_creator_mapping SET creator_id = ? WHERE creator_id = ?", targetId, duplicateId);
    }

    private static void mergeAuthor(JdbcTemplate jdbc, long duplicateId, long targetId) {
        List<Long> affectedBooks = jdbc.queryForList(
                "SELECT DISTINCT later.book_id " + DUPLICATE_AUTHOR_LINK_CLAUSE,
                Long.class, duplicateId, targetId, duplicateId, targetId);
        jdbc.update("DELETE later " + DUPLICATE_AUTHOR_LINK_CLAUSE, duplicateId, targetId, duplicateId, targetId);
        jdbc.update("UPDATE book_metadata_author_mapping SET author_id = ? WHERE author_id = ?", targetId, duplicateId);
        for (Long bookId : affectedBooks) {
            compactAuthorSortOrder(jdbc, bookId);
        }
        jdbc.update("""
                UPDATE author kept
                JOIN author merged ON merged.id = ?
                SET kept.description = COALESCE(NULLIF(TRIM(kept.description), ''), merged.description),
                    kept.asin = COALESCE(NULLIF(TRIM(kept.asin), ''), merged.asin)
                WHERE kept.id = ?
                """, duplicateId, targetId);
    }

    private static void compactAuthorSortOrder(JdbcTemplate jdbc, long bookId) {
        List<Integer> positions = jdbc.queryForList(
                "SELECT sort_order FROM book_metadata_author_mapping WHERE book_id = ? ORDER BY sort_order",
                Integer.class, bookId);
        for (int next = 0; next < positions.size(); next++) {
            int current = positions.get(next);
            if (current != next) {
                jdbc.update("UPDATE book_metadata_author_mapping SET sort_order = ? WHERE book_id = ? AND sort_order = ?",
                        next, bookId, current);
            }
        }
    }

    private static void fillBookNormalizedNames(JdbcTemplate jdbc) {
        List<BookNames> books = jdbc.query(
                "SELECT book_id, series_name, publisher FROM book_metadata WHERE series_name IS NOT NULL OR publisher IS NOT NULL",
                (rs, rowNum) -> new BookNames(
                        rs.getLong("book_id"),
                        NameNormalizer.normalizeOrNull(rs.getString("series_name")),
                        NameNormalizer.normalizeOrNull(rs.getString("publisher"))));
        jdbc.batchUpdate(
                "UPDATE book_metadata SET normalized_series_name = ?, normalized_publisher = ? WHERE book_id = ?",
                books,
                BATCH_SIZE,
                (ps, book) -> {
                    ps.setString(1, book.series());
                    ps.setString(2, book.publisher());
                    ps.setLong(3, book.id());
                });
    }

    private record LookupTable(String name, boolean notNull, String oldUnique, String mappingTable, String mappingColumn) {
    }

    private record Row(long id, String name) {
    }

    private record BookNames(long id, String series, String publisher) {
    }
}
