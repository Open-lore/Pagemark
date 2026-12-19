package org.booklore.service.browse;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.From;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.ListJoin;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Root;
import org.booklore.browse.SortContext;
import org.booklore.browse.SortOrderBuilder;
import org.booklore.browse.SortRegistry;
import org.booklore.model.entity.BookEntity;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Component
public class BookSortRegistry {

    private static final List<String> PROGRESS_PERCENT_FIELDS = List.of(
            "pdfProgressPercent", "epubProgressPercent", "cbxProgressPercent",
            "koreaderProgressPercent", "koboProgressPercent");

    private final SortRegistry<BookEntity> registry = build();

    public SortRegistry<BookEntity> registry() {
        return registry;
    }

    private static SortRegistry<BookEntity> build() {
        Map<String, SortOrderBuilder<BookEntity>> builders = new LinkedHashMap<>();

        builders.put("id", rootField("id"));
        builders.put("addedOn", rootField("addedOn"));

        for (String field : List.of(
                "title", "subtitle", "seriesName", "seriesNumber", "publisher", "publishedDate",
                "amazonRating", "amazonReviewCount", "goodreadsRating", "goodreadsReviewCount",
                "hardcoverRating", "hardcoverReviewCount", "ranobedbRating",
                "lubimyczytacRating",
                "audibleRating", "audibleReviewCount",
                "applebooksRating", "applebooksReviewCount",
                "doubanRating", "doubanReviewCount",
                "narrator", "pageCount", "language")) {
            builders.put(field, metadataField(switch (field) {
                case "seriesName" -> "normalizedSeriesName";
                case "publisher" -> "normalizedPublisher";
                default -> field;
            }));
        }

        for (String field : List.of("personalRating", "lastReadTime", "readStatus", "dateFinished")) {
            builders.put(field, progressField(field));
        }

        builders.put("authorName", authorField("normalizedName"));
        builders.put("authorSortName", authorField("sortName"));

        builders.put("readingProgress", readingProgress());
        builders.put("random", random());

        return new SortRegistry<>(builders);
    }

    private static SortOrderBuilder<BookEntity> rootField(String field) {
        return ctx -> List.of(order(ctx, ctx.root().get(field)));
    }

    private static SortOrderBuilder<BookEntity> metadataField(String field) {
        return ctx -> List.of(order(ctx, metadataJoin(ctx).get(field)));
    }

    private static SortOrderBuilder<BookEntity> progressField(String field) {
        return ctx -> List.of(order(ctx, progressJoin(ctx).get(field)));
    }

    private static SortOrderBuilder<BookEntity> authorField(String field) {
        return ctx -> List.of(order(ctx, authorJoin(ctx).get(field)));
    }

    private static SortOrderBuilder<BookEntity> readingProgress() {
        return ctx -> {
            CriteriaBuilder cb = ctx.cb();
            var progress = progressJoin(ctx);
            Expression<Float> greatest = null;
            for (String field : PROGRESS_PERCENT_FIELDS) {
                Expression<Float> value = cb.coalesce(progress.get(field), cb.literal(0f));
                greatest = greatest == null ? value : greatestOf(cb, greatest, value);
            }
            return List.of(order(ctx, greatest));
        };
    }

    private static SortOrderBuilder<BookEntity> random() {
        return ctx -> List.of(order(ctx, randomOrderExpression(ctx.cb(), ctx.root().<Long>get("id"), ctx.randomSeed())));
    }

    static Expression<byte[]> randomOrderExpression(CriteriaBuilder cb, Expression<Long> id, Integer randomSeed) {
        int seed = randomSeed == null ? 0 : randomSeed;
        return cb.function("md5", byte[].class, cb.concat(id.cast(String.class), ":" + seed));
    }

    private static Expression<Float> greatestOf(CriteriaBuilder cb, Expression<Float> a, Expression<Float> b) {
        return cb.<Float>selectCase()
                .when(cb.greaterThanOrEqualTo(a, b), a)
                .otherwise(b);
    }

    private static Order order(SortContext<BookEntity> ctx, Expression<?> expression) {
        return ctx.descending() ? ctx.cb().desc(expression) : ctx.cb().asc(expression);
    }

    private static Join<?, ?> getSortJoin(From<?, ?> root, String name) {
        String alias = "sort_" + name;
        for (var join : root.getJoins()) {
            if (!alias.equals(join.getAlias())) {
                continue;
            }

            if (!name.equals(join.getAttribute().getName())) {
                continue;
            }

            if (!JoinType.LEFT.equals(join.getJoinType())) {
                continue;
            }

            return join;
        }

        Join<?, ?> join = root.join(name, JoinType.LEFT);
        join.alias(alias);
        return join;
    }

    private static Join<?, ?> metadataJoin(SortContext<BookEntity> ctx) {
        Root<BookEntity> root = ctx.root();
        return getSortJoin(root, "metadata");
    }

    private static Join<?, ?> progressJoin(SortContext<BookEntity> ctx) {
        Root<BookEntity> root = ctx.root();

        var join = getSortJoin(root, "userBookProgress");

        CriteriaBuilder cb = ctx.cb();
        Path<?> joinUserId = join.get("user").get("id");
        join.on(ctx.userId() != null ? cb.equal(joinUserId, ctx.userId()) : cb.disjunction());

        return join;
    }

    private static Join<?, ?> authorJoin(SortContext<BookEntity> ctx) {
        var authors = (ListJoin<?, ?>) getSortJoin(metadataJoin(ctx), "authors");
        authors.on(ctx.cb().equal(authors.index(), 0));
        return authors;
    }
}
