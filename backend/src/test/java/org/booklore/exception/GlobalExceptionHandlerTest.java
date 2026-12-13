package org.booklore.exception;

import org.hibernate.exception.GenericJDBCException;
import org.hibernate.exception.SnapshotIsolationException;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.orm.jpa.JpaSystemException;
import org.springframework.web.HttpMediaTypeNotAcceptableException;

import java.sql.SQLException;
import java.util.List;

import static org.assertj.core.api.AssertionsForClassTypes.assertThat;

public class GlobalExceptionHandlerTest {
    @Test
    void handleGenericException_shouldUseSpringErrorResponse() {
        var ex = new HttpMediaTypeNotAcceptableException(List.of(MediaType.APPLICATION_OCTET_STREAM));
        var handler = new GlobalExceptionHandler();
        var response = handler.handleGenericException(ex);

        assertThat(response.getStatusCode().value()).isEqualTo(406);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getStatus()).isEqualTo(406);
        assertThat(response.getBody().getMessage()).isEqualTo("Acceptable representations: [application/octet-stream].");
    }

    @Test
    void handleJpaSnapshotIsolationException_shouldReturnConflictError() {
        var sqlError = new SQLException();
        var hibernateError = new SnapshotIsolationException("Record has changed since last read in table 'book'; try restarting transaction",
                sqlError, "update book set metadata_match_score=?,metadata_updated_at=? where id=?");
        var ex = new JpaSystemException(hibernateError);

        var handler = new GlobalExceptionHandler();
        var response = handler.handleJpaSnapshotIsolationException(ex);

        assertThat(response.getStatusCode().value()).isEqualTo(409);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getStatus()).isEqualTo(409);
        assertThat(response.getBody().getMessage()).isEqualTo("Book's data was changed, reload to try again");
    }

    @Test
    void handleJpaSnapshotIsolationException_shouldReturnGeneralServerError() {
        var sqlError = new SQLException();
        var hibernateError = new GenericJDBCException("this is a random jdbc exception",
                sqlError, "SELECT * FROM nothing;");
        var ex = new JpaSystemException(hibernateError);

        var handler = new GlobalExceptionHandler();
        var response = handler.handleJpaSnapshotIsolationException(ex);

        assertThat(response.getStatusCode().value()).isEqualTo(500);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getStatus()).isEqualTo(500);
        assertThat(response.getBody().getMessage()).isEqualTo("An unexpected error occurred.");
    }
}
