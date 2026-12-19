package org.booklore.repository;

import org.booklore.BookloreApplication;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.KoreaderUserEntity;
import org.booklore.model.entity.OpdsUserV2Entity;
import org.booklore.service.task.TaskCronService;
import org.booklore.test.DatabaseTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

@DatabaseTest
@SpringBootTest(classes = BookloreApplication.class)
@Transactional
@TestPropertySource(properties = {
        "app.path-config=build/tmp/test-config",
        "app.bookdrop-folder=build/tmp/test-bookdrop",
        "spring.main.allow-bean-definition-overriding=true",
        "spring.task.scheduling.enabled=false",
        "app.task.scan-library-cron=*/1 * * * * *",
        "app.task.process-bookdrop-cron=*/1 * * * * *",
        "app.features.oidc-enabled=false",
        "spring.jpa.properties.hibernate.connection.provider_disables_autocommit=false"
})
@Import(NormalizedLoginLookupTest.TestConfig.class)
class NormalizedLoginLookupTest {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private OpdsUserV2Repository opdsUserRepository;

    @Autowired
    private KoreaderUserRepository koreaderUserRepository;

    @TestConfiguration
    public static class TestConfig {
        @Bean
        @Primary
        public TaskCronService taskCronService() {
            return mock(TaskCronService.class);
        }
    }

    @Test
    void findsAUserWhateverTheCapitalsButNotWithoutTheAccent() {
        userRepository.saveAndFlush(user("José", "Jose@Example.com"));

        assertThat(userRepository.findByUsername(" JOSÉ ")).map(BookLoreUserEntity::getUsername).contains("José");
        assertThat(userRepository.findByEmail("jose@example.COM")).map(BookLoreUserEntity::getUsername).contains("José");
        assertThat(userRepository.findByUsername("Jose")).isEmpty();
        assertThatThrownBy(() -> userRepository.saveAndFlush(user("Other", " JOSE@example.com")))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void opdsUsernamesAreUniqueWhateverTheCapitalsButKeepTheirAccents() {
        BookLoreUserEntity owner = userRepository.saveAndFlush(user("owner", null));
        opdsUserRepository.saveAndFlush(OpdsUserV2Entity.builder().user(owner).username("José").passwordHash("hash").build());
        opdsUserRepository.saveAndFlush(OpdsUserV2Entity.builder().user(owner).username("Jose").passwordHash("hash").build());

        assertThat(opdsUserRepository.findByUsername(" JOSÉ ")).map(OpdsUserV2Entity::getUsername).contains("José");
        assertThatThrownBy(() -> opdsUserRepository.saveAndFlush(
                OpdsUserV2Entity.builder().user(owner).username("jose ").passwordHash("hash").build()))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void koreaderUsernamesAreUniqueWhateverTheCapitalsButKeepTheirAccents() {
        koreaderUserRepository.saveAndFlush(koreaderUser("José"));
        koreaderUserRepository.saveAndFlush(koreaderUser("Jose"));

        assertThat(koreaderUserRepository.findByUsername(" JOSÉ ")).map(KoreaderUserEntity::getUsername).contains("José");
        assertThatThrownBy(() -> koreaderUserRepository.saveAndFlush(koreaderUser("JOSE")))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void findsARenamedUserByItsNewNameOnly() {
        BookLoreUserEntity user = userRepository.saveAndFlush(user("Marta", null));

        user.setUsername("Martha");
        userRepository.saveAndFlush(user);

        assertThat(userRepository.findByUsername("martha")).map(BookLoreUserEntity::getId).contains(user.getId());
        assertThat(userRepository.findByUsername("marta")).isEmpty();
    }

    @Test
    void allowsMultipleUsersWithBlankEmailsAndIgnoresBlankEmailLookups() {
        userRepository.saveAndFlush(user("first", ""));
        userRepository.saveAndFlush(user("second", "   "));

        assertThat(userRepository.findByEmail("")).isEmpty();
        assertThat(userRepository.findByEmail("   ")).isEmpty();
        assertThat(userRepository.findByEmail(null)).isEmpty();
    }

    private static KoreaderUserEntity koreaderUser(String username) {
        return KoreaderUserEntity.builder().username(username).password("secret").passwordMD5("md5").build();
    }

    private static BookLoreUserEntity user(String username, String email) {
        return BookLoreUserEntity.builder()
                .username(username)
                .email(email)
                .name(username)
                .passwordHash("hash")
                .build();
    }
}
