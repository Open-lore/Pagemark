package org.booklore.service.browse;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.From;
import jakarta.persistence.criteria.Root;

@FunctionalInterface
public interface FacetValueSource<E> {

    Expression<?> resolve(Root<E> root, CriteriaQuery<?> query, CriteriaBuilder cb, BrowseScope scope);

    default Grouping grouping(Root<E> root, CriteriaQuery<?> query, CriteriaBuilder cb, BrowseScope scope) {
        Expression<?> value = resolve(root, query, cb, scope);
        return new Grouping(value, value, false);
    }

    record Grouping(Expression<?> by, Expression<?> shown, boolean normalized) {
    }

    @FunctionalInterface
    interface NamedRow<E> {
        From<?, ?> resolve(Root<E> root, CriteriaQuery<?> query, CriteriaBuilder cb, BrowseScope scope);
    }

    static <E> FacetValueSource<E> named(NamedRow<E> row) {
        return normalized(row, "name", "normalizedName");
    }

    static <E> FacetValueSource<E> normalized(NamedRow<E> row, String attribute, String normalizedAttribute) {
        return new FacetValueSource<>() {
            @Override
            public Expression<?> resolve(Root<E> root, CriteriaQuery<?> query, CriteriaBuilder cb, BrowseScope scope) {
                return row.resolve(root, query, cb, scope).get(attribute);
            }

            @Override
            public Grouping grouping(Root<E> root, CriteriaQuery<?> query, CriteriaBuilder cb, BrowseScope scope) {
                From<?, ?> from = row.resolve(root, query, cb, scope);
                return new Grouping(from.get(normalizedAttribute), cb.least(from.<String>get(attribute)), true);
            }
        };
    }
}
