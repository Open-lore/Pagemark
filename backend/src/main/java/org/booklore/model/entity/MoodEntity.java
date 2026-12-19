package org.booklore.model.entity;

import jakarta.persistence.*;
import lombok.*;
import org.booklore.util.NameNormalizer;
import org.hibernate.Hibernate;
import org.hibernate.annotations.BatchSize;

import java.util.HashSet;
import java.util.Objects;
import java.util.Set;

@Entity
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Table(name = "mood")
public class MoodEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "name", nullable = false)
    private String name;

    @Setter(AccessLevel.NONE)
    @Column(name = "normalized_name", nullable = false, unique = true, length = 512)
    private String normalizedName;

    @ManyToMany(mappedBy = "moods", fetch = FetchType.LAZY)
    @BatchSize(size = 20)
    @Builder.Default
    private Set<BookMetadataEntity> bookMetadataEntityList = new HashSet<>();

    @PrePersist
    @PreUpdate
    void computeNormalizedName() {
        normalizedName = NameNormalizer.normalize(name);
    }

    @Override
    public final boolean equals(Object o) {
        if (this == o) return true;
        if (o == null || Hibernate.getClass(this) != Hibernate.getClass(o)) return false;
        MoodEntity that = (MoodEntity) o;
        return getId() != null && Objects.equals(getId(), that.getId());
    }

    @Override
    public final int hashCode() {
        return Hibernate.getClass(this).hashCode();
    }
}

