package org.booklore.model.entity;

import jakarta.persistence.*;
import lombok.*;
import org.booklore.model.enums.ProvisioningMethod;
import org.booklore.util.LoginNormalizer;
import org.hibernate.Hibernate;
import org.hibernate.annotations.BatchSize;

import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;

@Getter
@Setter
@Builder
@AllArgsConstructor
@NoArgsConstructor
@Entity
@Table(name = "users")
public class BookLoreUserEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String username;

    @Setter(AccessLevel.NONE)
    @Column(name = "normalized_username", nullable = false, unique = true, length = 512)
    private String normalizedUsername;

    @Column(name = "password_hash", nullable = false)
    private String passwordHash;

    @Column(name = "is_default_password", nullable = false)
    private boolean isDefaultPassword;

    @Column(nullable = false)
    private String name;

    private String email;

    @Setter(AccessLevel.NONE)
    @Column(name = "normalized_email", unique = true, length = 512)
    private String normalizedEmail;

    @Builder.Default
    @Column(nullable = false, length = 16)
    private String locale = "en";

    @Builder.Default
    @Column(nullable = false, length = 32)
    private String theme = "grimmory";

    @Column(name = "theme_accent", length = 32)
    private String themeAccent;

    @Builder.Default
    @Column(name = "theme_sync_enabled", nullable = false)
    private boolean themeSyncEnabled = true;

    @Builder.Default
    @Column(name = "ui_font", nullable = false, length = 32)
    private String uiFont = "default";

    @Column(name = "provisioning_method")
    @Enumerated(EnumType.STRING)
    private ProvisioningMethod provisioningMethod;

    @Column(name = "oidc_subject")
    private String oidcSubject;

    @Column(name = "oidc_issuer", length = 512)
    private String oidcIssuer;

    @Column(name = "avatar_url", length = 1024)
    private String avatarUrl;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @OneToOne(mappedBy = "user", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    private UserPermissionsEntity permissions;

    @BatchSize(size = 20)
    @OneToMany(mappedBy = "user", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @Builder.Default
    private Set<ShelfEntity> shelves = new HashSet<>();

    @BatchSize(size = 20)
    @ManyToMany(fetch = FetchType.LAZY)
    @JoinTable(name = "user_library_mapping", joinColumns = @JoinColumn(name = "user_id"), inverseJoinColumns = @JoinColumn(name = "library_id"))
    @Builder.Default
    private Set<LibraryEntity> libraries = new HashSet<>();

    @BatchSize(size = 20)
    @OneToMany(mappedBy = "user", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @Builder.Default
    private Set<UserSettingEntity> settings = new HashSet<>();

    @OneToOne(mappedBy = "bookLoreUser", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    private KoreaderUserEntity koreaderUser;

    @BatchSize(size = 20)
    @OneToMany(mappedBy = "user", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @Builder.Default
    private Set<ReadingSessionEntity> readingSessions = new HashSet<>();

    @BatchSize(size = 20)
    @OneToMany(mappedBy = "user", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @Builder.Default
    private Set<UserContentRestrictionEntity> contentRestrictions = new HashSet<>();

    @PrePersist
    public void prePersist() {
        this.createdAt = LocalDateTime.now();
        computeNormalizedLogins();
    }

    @PreUpdate
    void computeNormalizedLogins() {
        normalizedUsername = LoginNormalizer.normalize(username);
        normalizedEmail = LoginNormalizer.normalizeOrNull(email);
    }

    @Override
    public final boolean equals(Object o) {
        if (this == o) return true;
        if (o == null || Hibernate.getClass(this) != Hibernate.getClass(o)) return false;
        BookLoreUserEntity that = (BookLoreUserEntity) o;
        return getId() != null && Objects.equals(getId(), that.getId());
    }

    @Override
    public final int hashCode() {
        return Hibernate.getClass(this).hashCode();
    }
}
