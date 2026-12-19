package org.booklore.model.entity;

import jakarta.persistence.*;
import lombok.*;
import org.booklore.util.LoginNormalizer;

import java.time.Instant;

@Entity
@Table(name = "koreader_user")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class KoreaderUserEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 100)
    private String username;

    @Setter(AccessLevel.NONE)
    @Column(name = "normalized_username", nullable = false, unique = true, length = 512)
    private String normalizedUsername;

    @Column(nullable = false)
    private String password;

    @Column(name = "password_md5", nullable = false)
    private String passwordMD5;

    @Column(name = "created_at", nullable = false, updatable = false)
    @Builder.Default
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at")
    private Instant updatedAt;

    @Column(name = "sync_enabled", nullable = false)
    @Builder.Default
    private boolean syncEnabled = false;

    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "booklore_user_id")
    private BookLoreUserEntity bookLoreUser;

    @PrePersist
    void computeNormalizedUsername() {
        normalizedUsername = LoginNormalizer.normalize(username);
    }

    @PreUpdate
    public void preUpdate() {
        updatedAt = Instant.now();
        computeNormalizedUsername();
    }
}
