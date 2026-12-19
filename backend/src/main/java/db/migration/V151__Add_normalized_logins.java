package db.migration;

import org.booklore.util.LoginNormalizer;
import org.flywaydb.core.api.FlywayException;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class V151__Add_normalized_logins extends BaseJavaMigration {

    private static final int BATCH_SIZE = 1000;
    private static final String NORMALIZED_TYPE = "VARCHAR(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";

    private static final List<LoginColumn> COLUMNS = List.of(
            new LoginColumn("users", "username", true, "username", "uq_users_normalized_username"),
            new LoginColumn("users", "email", false, "email", "uq_users_normalized_email"),
            new LoginColumn("opds_user_v2", "username", true, "uq_username", "uq_username"),
            new LoginColumn("koreader_user", "username", true, "username", "uq_koreader_user_normalized_username"));

    @Override
    public void migrate(Context context) {
        JdbcTemplate jdbc = new JdbcTemplate(new SingleConnectionDataSource(context.getConnection(), true));
        Map<LoginColumn, Map<Long, String>> normalizedByColumn = new LinkedHashMap<>();
        for (LoginColumn column : COLUMNS) {
            normalizedByColumn.put(column, normalizedWithoutClashes(jdbc, column));
        }
        for (LoginColumn column : COLUMNS) {
            applyNormalizedColumn(jdbc, column, normalizedByColumn.get(column));
        }
    }

    private static void applyNormalizedColumn(JdbcTemplate jdbc, LoginColumn column, Map<Long, String> normalizedById) {
        String table = column.table();
        String normalizedColumn = column.normalizedColumn();
        jdbc.execute("ALTER TABLE " + table + " ADD COLUMN IF NOT EXISTS " + normalizedColumn + " " + NORMALIZED_TYPE);
        jdbc.batchUpdate(
                "UPDATE " + table + " SET " + normalizedColumn + " = ? WHERE id = ?",
                normalizedById.entrySet(),
                BATCH_SIZE,
                (ps, row) -> {
                    ps.setString(1, row.getValue());
                    ps.setLong(2, row.getKey());
                });
        if (column.notNull()) {
            jdbc.execute("ALTER TABLE " + table + " MODIFY " + normalizedColumn + " " + NORMALIZED_TYPE + " NOT NULL");
        }
        jdbc.execute("ALTER TABLE " + table + " DROP INDEX IF EXISTS " + column.oldUnique());
        jdbc.execute("ALTER TABLE " + table + " ADD UNIQUE INDEX IF NOT EXISTS " + column.normalizedUnique()
                + " (" + normalizedColumn + ")");
    }

    private static Map<Long, String> normalizedWithoutClashes(JdbcTemplate jdbc, LoginColumn column) {
        Map<Long, String> normalizedById = new LinkedHashMap<>();
        Map<String, String> rowsByNormalized = new HashMap<>();
        jdbc.query("SELECT id, " + column.column() + " FROM " + column.table() + " ORDER BY id", rs -> {
            long id = rs.getLong("id");
            String value = rs.getString(column.column());
            String normalized = column.notNull()
                    ? LoginNormalizer.normalize(value)
                    : LoginNormalizer.normalizeOrNull(value);
            if (normalized == null) {
                normalizedById.put(id, null);
                return;
            }
            String row = id + " (\"" + value + "\")";
            String other = rowsByNormalized.putIfAbsent(normalized, row);
            if (other != null) {
                throw new FlywayException("Duplicate normalized " + column.column() + " in " + column.table()
                        + ": rows " + other + " and " + row + " both normalize to \"" + normalized
                        + "\". Update or delete one row and restart.");
            }
            normalizedById.put(id, normalized);
        });
        return normalizedById;
    }

    private record LoginColumn(String table, String column, boolean notNull, String oldUnique, String normalizedUnique) {
        String normalizedColumn() {
            return "normalized_" + column;
        }
    }
}
