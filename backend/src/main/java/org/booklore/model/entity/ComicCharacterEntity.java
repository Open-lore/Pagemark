package org.booklore.model.entity;

import jakarta.persistence.*;
import lombok.*;
import org.booklore.util.NameNormalizer;

@Entity
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Table(name = "comic_character")
public class ComicCharacterEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "name", nullable = false)
    private String name;

    @Setter(AccessLevel.NONE)
    @Column(name = "normalized_name", nullable = false, unique = true, length = 512)
    private String normalizedName;

    @PrePersist
    @PreUpdate
    void computeNormalizedName() {
        normalizedName = NameNormalizer.normalize(name);
    }
}
