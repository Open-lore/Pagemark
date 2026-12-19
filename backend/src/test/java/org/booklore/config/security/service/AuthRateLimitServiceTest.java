package org.booklore.config.security.service;

import org.booklore.service.audit.AuditService;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

class AuthRateLimitServiceTest {

    @Test
    void spellingsThatLogInAsOneUserShareOneAttemptCounter() {
        AuthRateLimitService limiter = new AuthRateLimitService(mock(AuditService.class));

        for (String spelling : List.of("admin", "ADMIN", " admin", "admin\u2003", "\u3000Admin")) {
            limiter.recordFailedLoginAttemptByUsername(spelling);
        }

        assertThatThrownBy(() -> limiter.checkLoginRateLimitByUsername("admin")).isNotNull();
    }
}
