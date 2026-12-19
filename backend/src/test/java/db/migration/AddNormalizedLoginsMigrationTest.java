package db.migration;

import org.booklore.test.TestcontainersConfiguration;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.flywaydb.core.api.configuration.Configuration;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.testcontainers.containers.JdbcDatabaseContainer;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Tag("database")
class AddNormalizedLoginsMigrationTest {

    @Test
    void fillsNormalizedLoginsAndCanRunAgain() throws SQLException {
        try (JdbcDatabaseContainer<?> container = TestcontainersConfiguration.newDatabase()) {
            container.start();
            FluentConfiguration flyway = flyway(container);
            flyway.target("150").load().migrate();

            try (Connection connection = connect(container)) {
                JdbcTemplate jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
                long admin = insertUser(jdbc, " Admin", "Admin@Example.com");
                long jose = insertUser(jdbc, "José", null);
                long blankEmail = insertUser(jdbc, "Blank", "   ");

                flyway.target("151").load().migrate();
                jdbc.update("UPDATE users SET email = NULL WHERE id = ?", admin);
                new V151__Add_normalized_logins().migrate(contextFor(connection));

                assertThat(normalizedLogins(jdbc, admin)).containsExactly("admin", null);
                assertThat(normalizedLogins(jdbc, jose)).containsExactly("josé", null);
                assertThat(normalizedLogins(jdbc, blankEmail)).containsExactly("blank", null);
                assertThatThrownBy(() -> jdbc.update(
                        "INSERT INTO users (username, normalized_username, password_hash, name) VALUES (?, ?, 'hash', 'Name')",
                        "ADMIN", "admin"))
                        .isInstanceOf(DataIntegrityViolationException.class);
                jdbc.update(
                        "INSERT INTO users (username, normalized_username, password_hash, name) VALUES (?, ?, 'hash', 'Name')",
                        "Jose", "jose");
            }
        }
    }

    @Test
    void refusesUsernamesThatNormalizeTheSameAndChangesNothing() throws SQLException {
        try (JdbcDatabaseContainer<?> container = TestcontainersConfiguration.newDatabase()) {
            container.start();
            FluentConfiguration flyway = flyway(container);
            flyway.target("150").load().migrate();

            try (Connection connection = connect(container)) {
                JdbcTemplate jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
                long admin = insertUser(jdbc, "admin", null);
                long spaced = insertUser(jdbc, " Admin", null);

                assertThatThrownBy(() -> flyway.target("151").load().migrate())
                        .isInstanceOf(FlywayException.class)
                        .hasStackTraceContaining("Duplicate normalized username in users: rows " + admin
                                + " (\"admin\") and " + spaced + " (\" Admin\") both normalize to \"admin\"");
                assertThat(jdbc.queryForObject(
                        "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()"
                                + " AND table_name = 'users' AND column_name = 'normalized_username'",
                        Integer.class)).isZero();
            }
        }
    }

    private static FluentConfiguration flyway(JdbcDatabaseContainer<?> container) {
        return Flyway.configure()
                .dataSource(container.getJdbcUrl(), container.getUsername(), container.getPassword())
                .locations("classpath:db/migration");
    }

    private static Connection connect(JdbcDatabaseContainer<?> container) throws SQLException {
        return DriverManager.getConnection(container.getJdbcUrl(), container.getUsername(), container.getPassword());
    }

    private static long insertUser(JdbcTemplate jdbc, String username, String email) {
        return jdbc.queryForObject(
                "INSERT INTO users (username, email, password_hash, name) VALUES (?, ?, 'hash', 'Name') RETURNING id",
                Long.class, username, email);
    }

    private static List<String> normalizedLogins(JdbcTemplate jdbc, long id) {
        return jdbc.queryForObject(
                "SELECT normalized_username, normalized_email FROM users WHERE id = ?",
                (rs, rowNum) -> Arrays.asList(rs.getString(1), rs.getString(2)),
                id);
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
