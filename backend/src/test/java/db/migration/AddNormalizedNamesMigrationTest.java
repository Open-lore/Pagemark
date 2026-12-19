package db.migration;

import org.booklore.test.TestcontainersConfiguration;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.configuration.Configuration;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.testcontainers.containers.JdbcDatabaseContainer;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@Tag("database")
class AddNormalizedNamesMigrationTest {

    @Test
    void mergesNamesThatAnOlderCollationKeptApartAndCanRunAgain() throws SQLException {
        try (JdbcDatabaseContainer<?> container = TestcontainersConfiguration.newDatabase()) {
            container.start();
            FluentConfiguration flyway = Flyway.configure()
                    .dataSource(container.getJdbcUrl(), container.getUsername(), container.getPassword())
                    .locations("classpath:db/migration");
            flyway.target("150").load().migrate();

            try (Connection connection = DriverManager.getConnection(
                    container.getJdbcUrl(), container.getUsername(), container.getPassword())) {
                JdbcTemplate jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
                jdbc.execute("ALTER TABLE author MODIFY name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci");
                jdbc.execute("SET FOREIGN_KEY_CHECKS = 0");
                long nesboWithStroke = insertNamed(jdbc, "author", "Jo Nesbø");
                long nesboPlain = insertNamed(jdbc, "author", "Jo Nesbo");
                long translator = insertNamed(jdbc, "author", "Don Bartlett");
                long editor = insertNamed(jdbc, "author", "Jane Editor");
                jdbc.execute("INSERT INTO book_metadata (book_id, title, series_name, publisher)"
                        + " VALUES (1, 'The Snowman', 'Die Straße', 'Æon Books'), (2, 'The Bat', NULL, NULL),"
                        + " (3, 'The Leopard', NULL, NULL), (4, 'Cockroaches', NULL, NULL),"
                        + " (5, 'The Redbreast', NULL, NULL), (6, 'Nemesis', NULL, NULL), (7, 'Police', NULL, NULL)");
                jdbc.update("UPDATE author SET description = '   ', asin = 'B00KEPT' WHERE id = ?", nesboWithStroke);
                jdbc.update("UPDATE author SET description = 'Norwegian writer', asin = 'B00DUP' WHERE id = ?", nesboPlain);
                jdbc.execute("INSERT INTO book_metadata_author_mapping (book_id, author_id, sort_order) VALUES"
                        + " (1, " + nesboPlain + ", 0), (1, " + translator + ", 1), (1, " + nesboWithStroke + ", 2),"
                        + " (2, " + nesboPlain + ", 0),"
                        + " (3, " + translator + ", 0), (3, " + nesboWithStroke + ", 1), (3, " + nesboPlain + ", 2), (3, " + editor + ", 3),"
                        + " (4, " + translator + ", 0),"
                        + " (5, " + editor + ", 0),"
                        + " (6, " + editor + ", 0),"
                        + " (7, " + nesboPlain + ", 0), (7, " + nesboWithStroke + ", 1), (7, " + translator + ", 2)");
                jdbc.execute("ALTER TABLE category MODIFY name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL");
                jdbc.execute("ALTER TABLE comic_creator MODIFY name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL");
                long strasse = insertNamed(jdbc, "category", "Straße");
                long strassePlain = insertNamed(jdbc, "category", "strasse");
                long soren = insertNamed(jdbc, "comic_creator", "Søren");
                long sorenPlain = insertNamed(jdbc, "comic_creator", "Soren");
                jdbc.execute("INSERT INTO book_metadata_category_mapping (book_id, category_id) VALUES"
                        + " (1, " + strasse + "), (1, " + strassePlain + "), (2, " + strassePlain + ")");
                jdbc.execute("INSERT INTO comic_metadata_creator_mapping (book_id, creator_id, role) VALUES"
                        + " (1, " + soren + ", 'PENCILLER'), (1, " + sorenPlain + ", 'PENCILLER'), (1, " + sorenPlain + ", 'INKER')");

                jdbc.execute("ANALYZE TABLE book_metadata_author_mapping");
                flyway.target("latest").load().migrate();
                new V152__Add_normalized_names().migrate(contextFor(connection));

                assertThat(rows(jdbc, "SELECT name, normalized_name, description, asin FROM author ORDER BY id"))
                        .containsExactly(
                                "Jo Nesbø|jo nesbo|Norwegian writer|B00KEPT",
                                "Don Bartlett|don bartlett|null|null",
                                "Jane Editor|jane editor|null|null");
                assertThat(rows(jdbc, "SELECT book_id, author_id, sort_order FROM book_metadata_author_mapping"
                        + " ORDER BY book_id, sort_order"))
                        .containsExactly(
                                "1|" + nesboWithStroke + "|0",
                                "1|" + translator + "|1",
                                "2|" + nesboWithStroke + "|0",
                                "3|" + translator + "|0",
                                "3|" + nesboWithStroke + "|1",
                                "3|" + editor + "|2",
                                "4|" + translator + "|0",
                                "5|" + editor + "|0",
                                "6|" + editor + "|0",
                                "7|" + nesboWithStroke + "|0",
                                "7|" + translator + "|1");
                assertThat(rows(jdbc, "SELECT normalized_series_name, normalized_publisher FROM book_metadata WHERE book_id = 1"))
                        .containsExactly("die strasse|aeon books");
                assertThat(rows(jdbc, "SELECT id, name, normalized_name FROM category"))
                        .containsExactly(strasse + "|Straße|strasse");
                assertThat(rows(jdbc, "SELECT book_id, category_id FROM book_metadata_category_mapping ORDER BY book_id"))
                        .containsExactly("1|" + strasse, "2|" + strasse);
                assertThat(rows(jdbc, "SELECT book_id, creator_id, role FROM comic_metadata_creator_mapping ORDER BY role"))
                        .containsExactly("1|" + soren + "|INKER", "1|" + soren + "|PENCILLER");
            }
        }
    }

    private static long insertNamed(JdbcTemplate jdbc, String table, String name) {
        return jdbc.queryForObject("INSERT INTO " + table + " (name) VALUES (?) RETURNING id", Long.class, name);
    }

    private static List<String> rows(JdbcTemplate jdbc, String sql) {
        return jdbc.query(sql, (rs, rowNum) -> {
            int columns = rs.getMetaData().getColumnCount();
            List<String> values = new ArrayList<>(columns);
            for (int column = 1; column <= columns; column++) {
                values.add(rs.getString(column));
            }
            return String.join("|", values);
        });
    }

    private static Context contextFor(Connection connection) {
        return new Context() {
            @Override
            public Configuration getConfiguration() {
                return null;
            }

            @Override
            public Connection getConnection() {
                return connection;
            }
        };
    }
}
