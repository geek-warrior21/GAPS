import type { TopicTier } from "@gaps/contracts";
import { sql, type DbClient } from "@gaps/db";
import { reviewedForUnder13 } from "../catalog/match";
import { areDraftsServable, runtimeEnv } from "../runtime-policy";

/**
 * The catalog search that runs inside Gaps (E3.3, founder decision A3; also E3.2 recommendations):
 * PostgreSQL full text (any of the query's words, ranked) plus trigram similarity (typos, plurals)
 * over ready catalog course titles, descriptions and concept titles. No model is called and the query is never stored or logged.
 *
 * "Catalog" here is the reviewed catalog: curated courses and topics staff generated for the
 * catalog (`course_topics.created_from = 'catalog'`), never topics other learners typed. Adult-tier
 * topics are left out for under-18 learners.
 */
export interface CatalogSearchHit {
  readonly courseId: string;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
  readonly categoryId: string;
}

/** Trigram word-similarity threshold for a near match (typos, plurals). */
const WORD_SIMILARITY_MIN = 0.45;

export async function searchCatalog(
  db: DbClient,
  params: {
    readonly query: string;
    readonly tier: TopicTier;
    readonly limit?: number;
    readonly excludeCourseIds?: readonly string[];
    /**
     * A3 (Session 15): catalog-only learners (under 13 without a class, or a catalog-only class)
     * see curated courses and catalog topics staff reviewed for under-13 use, nothing else.
     */
    readonly reviewedOnly?: boolean;
    readonly env?: Record<string, string | undefined>;
  },
): Promise<CatalogSearchHit[]> {
  const q = params.query.replace(/\s+/g, " ").trim().slice(0, 120);
  if (q.length < 2) return [];
  const limit = Math.max(1, Math.min(params.limit ?? 10, 25));
  const exclude = params.excludeCourseIds ?? [];
  const mustBeReviewed = Boolean(
    params.reviewedOnly || !areDraftsServable(params.env ?? runtimeEnv()),
  );
  const result = await db.execute(sql`
    WITH docs AS (
      SELECT
        c.id,
        c.student_title AS title,
        c.description,
        c.icon,
        c.category_id,
        to_tsvector(
          'english',
          c.title || ' ' || c.student_title || ' ' || c.description || ' ' ||
            coalesce(cat.title, '') || ' ' ||
            coalesce((
              SELECT string_agg('class ' || g::text, ' ')
              FROM generate_series(coalesce(c.grade_min, 0), coalesce(c.grade_max, -1)) AS g
              WHERE g >= 6 AND g <= 12
            ), '') || ' ' ||
            coalesce(string_agg(k.title || ' ' || k.student_title, ' '), '')
        ) AS doc,
        lower(
          c.title || ' ' || c.student_title || ' ' || coalesce(cat.title, '') || ' ' ||
            coalesce(string_agg(k.title, ' '), '')
        ) AS words
      FROM courses c
      LEFT JOIN categories cat ON cat.id = c.category_id
      LEFT JOIN course_topics t ON t.course_id = c.id
      LEFT JOIN chapters ch ON ch.course_id = c.id
      LEFT JOIN concepts k ON k.chapter_id = ch.id
      WHERE c.status = 'ready'
        AND EXISTS (
          SELECT 1 FROM chapters ch2
          JOIN concepts k2 ON k2.chapter_id = ch2.id
          WHERE ch2.course_id = c.id
        )
        AND (c.kind = 'curated' OR t.created_from = 'catalog')
        AND (${!mustBeReviewed} OR c.kind = 'curated' OR EXISTS (
          SELECT 1 FROM catalog_topics ct
          WHERE ct.course_id = c.id AND ${reviewedForUnder13("ct")}
        ))
        AND (${params.tier} = 'adult' OR coalesce(t.policy_tier, 'under_18') <> 'adult')
      GROUP BY c.id, cat.title
    )
    SELECT
      id,
      title,
      description,
      icon,
      category_id,
      ts_rank(doc, nullif(replace(plainto_tsquery('english', ${q})::text, '&', '|'), '')::tsquery) AS rank,
      word_similarity(lower(${q}), words) AS sim
    FROM docs
    WHERE (doc @@ nullif(replace(plainto_tsquery('english', ${q})::text, '&', '|'), '')::tsquery
        OR word_similarity(lower(${q}), words) >= ${WORD_SIMILARITY_MIN})
      ${
        exclude.length > 0
          ? sql`AND id NOT IN (${sql.join(
              exclude.map((id) => sql`${id}`),
              sql`, `,
            )})`
          : sql``
      }
    ORDER BY rank DESC, sim DESC, title ASC
    LIMIT ${limit}
  `);
  const rows = (
    Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])
  ) as Array<{
    id: string;
    title: string;
    description: string;
    icon: string;
    category_id: string;
  }>;
  return rows.map((r) => ({
    courseId: r.id,
    title: r.title,
    description: r.description,
    icon: r.icon,
    categoryId: r.category_id,
  }));
}
