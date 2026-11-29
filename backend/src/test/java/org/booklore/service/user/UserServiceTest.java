package org.booklore.service.user;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.APIException;
import org.booklore.mapper.custom.BookLoreUserTransformer;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.request.UpdateUserSettingRequest;
import org.booklore.model.dto.request.UserProfileUpdateRequest;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.UserPermissionsEntity;
import org.booklore.model.entity.UserSettingEntity;
import org.booklore.repository.LibraryRepository;
import org.booklore.repository.UserRepository;
import org.booklore.service.audit.AuditService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import tools.jackson.databind.ObjectMapper;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class UserServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private LibraryRepository libraryRepository;

    @Mock
    private AuthenticationService authenticationService;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Spy
    private ObjectMapper objectMapper = new ObjectMapper();

    @Mock
    private BookLoreUserTransformer bookLoreUserTransformer;

    @Mock
    private AuditService auditService;

    @InjectMocks
    private UserService userService;

    @Test
    void updateUserProfile_allowsSelfToUpdateLocaleAndTheme() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setLocale("de");
        request.setTheme("custom");
        request.setThemeAccent("teal");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));
        when(userRepository.save(user)).thenReturn(user);
        when(bookLoreUserTransformer.toDTO(user)).thenAnswer(invocation -> currentUser(1L, false));

        userService.updateUserProfile(1L, request);

        assertThat(user.getLocale()).isEqualTo("de");
        assertThat(user.getTheme()).isEqualTo("custom");
        assertThat(user.getThemeAccent()).isEqualTo("teal");
        verify(userRepository).save(user);
    }

    @Test
    void updateUserProfile_clearsThemeAccentWhenThemeIsNotCustom() {
        BookLoreUserEntity user = userEntity(1L);
        user.setTheme("custom");
        user.setThemeAccent("teal");
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setTheme("cobalt");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));
        when(userRepository.save(user)).thenReturn(user);
        when(bookLoreUserTransformer.toDTO(user)).thenAnswer(invocation -> currentUser(1L, false));

        userService.updateUserProfile(1L, request);

        assertThat(user.getTheme()).isEqualTo("cobalt");
        assertThat(user.getThemeAccent()).isNull();
        verify(userRepository).save(user);
    }

    @Test
    void updateUserProfile_updatesThemeSyncFlagWithoutClearingAccountTheme() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setThemeSyncEnabled(false);

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));
        when(userRepository.save(user)).thenReturn(user);
        when(bookLoreUserTransformer.toDTO(user)).thenAnswer(invocation -> currentUser(1L, false));

        userService.updateUserProfile(1L, request);

        assertThat(user.getTheme()).isEqualTo("grimmory");
        assertThat(user.getThemeAccent()).isNull();
        assertThat(user.isThemeSyncEnabled()).isFalse();
        verify(userRepository).save(user);
    }

    @Test
    void updateUserProfile_updatesUiFont() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setUiFont("atkinson");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));
        when(userRepository.save(user)).thenReturn(user);
        when(bookLoreUserTransformer.toDTO(user)).thenAnswer(invocation -> currentUser(1L, false));

        userService.updateUserProfile(1L, request);

        assertThat(user.getUiFont()).isEqualTo("atkinson");
        verify(userRepository).save(user);
    }

    @ParameterizedTest(name = "Rejects unsupported locale {0}")
    @ValueSource(strings = { "z", "zzzz", "-", "--", "---", "ZZ", "  ", "1", "12", "123" })
    void updateUserProfile_rejectsUnsupportedLocale(String locale) {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setLocale(locale);

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));

        assertThatThrownBy(() -> userService.updateUserProfile(1L, request))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Unsupported locale");

        verify(userRepository, never()).save(any());
    }

    @Test
    void updateUserProfile_rejectsUnsupportedUiFont() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setUiFont("papyrus");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));

        assertThatThrownBy(() -> userService.updateUserProfile(1L, request))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Unsupported UI font");

        verify(userRepository, never()).save(any());
    }

    @Test
    void updateUserProfile_rejectsUnsupportedTheme() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setTheme("neon");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));

        assertThatThrownBy(() -> userService.updateUserProfile(1L, request))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Unsupported theme");

        verify(userRepository, never()).save(any());
    }

    @Test
    void updateUserProfile_rejectsUnsupportedThemeAccent() {
        BookLoreUserEntity user = userEntity(1L);
        user.setTheme("custom");
        user.setThemeAccent("teal");
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setThemeAccent("chartreuse");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));

        assertThatThrownBy(() -> userService.updateUserProfile(1L, request))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Unsupported theme accent");

        verify(userRepository, never()).save(any());
    }

    @Test
    void updateUserProfile_rejectsThemeAccentWhenThemeIsNotCustom() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setThemeAccent("teal");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));

        assertThatThrownBy(() -> userService.updateUserProfile(1L, request))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Theme accent can only be set");

        verify(userRepository, never()).save(any());
    }

    @Test
    void updateUserProfile_rejectsCustomThemeWithoutThemeAccent() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setTheme("custom");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(1L, false));

        assertThatThrownBy(() -> userService.updateUserProfile(1L, request))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Theme accent is required");

        verify(userRepository, never()).save(any());
    }

    @Test
    void updateUserProfile_rejectsNonAdminUpdatingAnotherUser() {
        BookLoreUserEntity user = userEntity(1L);
        UserProfileUpdateRequest request = new UserProfileUpdateRequest();
        request.setLocale("de");

        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(user));
        when(authenticationService.getAuthenticatedUser()).thenReturn(currentUser(2L, false));

        assertThatThrownBy(() -> userService.updateUserProfile(1L, request))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("permission to update this User");

        verify(userRepository, never()).save(any());
    }

    @Test
    void updateUserSetting_validatesAndPersistsSidebarLayout() {
        BookLoreUserEntity user = userEntity(1L);
        user.setSettings(new HashSet<>());
        UpdateUserSettingRequest request = new UpdateUserSettingRequest();
        request.setKey("sidebarLayout");
        request.setValue(Map.of(
                "shelf", Map.of("sort", "manual", "order", List.of("shelf:2", "shelf:1")),
                "main", Map.of("hidden", List.of("notebook"))
        ));

        when(userRepository.findByIdWithSettings(1L)).thenReturn(Optional.of(user));

        userService.updateUserSetting(1L, request);

        verify(userRepository).save(user);
        UserSettingEntity saved = user.getSettings().iterator().next();
        assertThat(saved.getSettingKey()).isEqualTo("sidebarLayout");
        assertThat(saved.getSettingValue()).contains("\"sort\":\"manual\"");
        assertThat(saved.getSettingValue()).contains("\"hidden\":[]");
        assertThat(saved.getSettingValue()).contains("\"order\":[]");
    }

    @Test
    void updateUserSetting_rejectsInvalidSidebarLayout() {
        BookLoreUserEntity user = userEntity(1L);
        user.setSettings(new HashSet<>());
        UpdateUserSettingRequest badSort = new UpdateUserSettingRequest();
        badSort.setKey("sidebarLayout");
        badSort.setValue(Map.of("shelf", Map.of("sort", "random", "order", List.of(), "hidden", List.of())));

        when(userRepository.findByIdWithSettings(1L)).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> userService.updateUserSetting(1L, badSort))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Unsupported sidebar sort");

        UpdateUserSettingRequest badShape = new UpdateUserSettingRequest();
        badShape.setKey("sidebarLayout");
        badShape.setValue("not-a-layout");

        assertThatThrownBy(() -> userService.updateUserSetting(1L, badShape))
                .isInstanceOf(APIException.class)
                .hasMessageContaining("Invalid sidebar layout");

        verify(userRepository, never()).save(any());
        assertThat(user.getSettings()).isEmpty();
    }

    private BookLoreUserEntity userEntity(Long id) {
        BookLoreUserEntity user = new BookLoreUserEntity();
        user.setId(id);
        user.setUsername("admin");
        user.setName("Admin");
        user.setLocale("en");
        user.setTheme("grimmory");
        user.setPermissions(new UserPermissionsEntity());
        return user;
    }

    private BookLoreUser currentUser(Long id, boolean admin) {
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();
        permissions.setAdmin(admin);
        return BookLoreUser.builder()
                .id(id)
                .username("admin")
                .name("Admin")
                .locale("en")
                .theme("grimmory")
                .permissions(permissions)
                .build();
    }
}
