package org.booklore.service.user;

import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import tools.jackson.databind.ObjectMapper;

import java.util.HashSet;
import java.util.Set;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class DefaultSettingInitializerTest {

    @Mock
    private UserRepository userRepository;
    @Mock
    private ObjectMapper objectMapper;
    @Mock
    private DefaultUserSettingsProvider settingsProvider;
    @InjectMocks
    private DefaultSettingInitializer initializer;

    @Test
    void doesNotBlockWhileAnotherThreadInitializesTheSameUser() throws Exception {
        BookLoreUser user = BookLoreUser.builder().id(4711L).build();
        BookLoreUserEntity entity = new BookLoreUserEntity();
        entity.setSettings(new HashSet<>());
        CountDownLatch loading = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        when(settingsProvider.getAllKeys()).thenReturn(Set.of());
        // stands in for the initializing thread waiting for a database connection
        when(userRepository.findByIdWithSettings(4711L)).thenAnswer(_ -> {
            loading.countDown();
            release.await();
            return Optional.of(entity);
        });

        // not the common pool: with 2 CPUs it has a single worker, which the first call keeps blocked
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            CompletableFuture<Void> first = CompletableFuture.runAsync(() -> initializer.ensureDefaultSettings(user), executor);
            try {
                assertTrue(loading.await(5, TimeUnit.SECONDS));
                CompletableFuture.runAsync(() -> initializer.ensureDefaultSettings(user), executor).get(5, TimeUnit.SECONDS);
            } finally {
                release.countDown();
            }
            first.get(5, TimeUnit.SECONDS);
        }

        verify(userRepository, times(1)).findByIdWithSettings(4711L);
    }
}
