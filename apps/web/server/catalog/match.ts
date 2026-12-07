import { normaliseTopicQuery } from "@gaps/content/catalog-plan";
import type { TopicTier } from "@gaps/contracts";
import { sql, type DbClient } from "@gaps/db";

/**
 * Session 15: catalog first. Before a typed topic reaches the topic gate (a model call), it is
 * matched against the premade catalog (plan titles and aliases of built topics) and against ready
 * topics other learners generated. No model is called, and the text is never stored or logged.
 *
 * How "close enough" is decided:
 * - Both sides are normalised (normaliseTopicQuery): lowercase words, a class hint taken out
 *   ("class 7 fractions" → "fractions", class 7), and filler words removed (requests, joining
 *   words, syllabus and subject names).
 * - Score: the best pg_trgm score over the topic's names (title and each alias): similarity,
 *   word_similarity of the typed words within the name, and of the name within the typed words
 *   (names of 4+ characters). Typos and plurals keep a high score.
 * - Class: a class named in the text, or else the learner's own class, adds LEVEL_BONUS to topics at
 *   that class; a different named class subtracts LEVEL_PENALTY.
 * - Close: score ≥ CLOSE_MIN. Up to MAX_OFFERS close topics are offered ("Ready now").
 * - Exact: a catalog topic (never a learner's) whose normalised name equals the normalised text,
 *   at the named class, or else the learner's class, or the only class that has that name. It
 *   opens at once and skips the topic gate.
 */
export const CLOSE_MIN = 0.6;
export const LEVEL_BONUS = 0.05;
export const LEVEL_PENALTY = 0.15;
export const MAX_OFFERS = 3;

export interface CatalogMatch {
  readonly courseId: string;
  readonly title: string;
  readonly icon: string;
  /** catalog: a premade plan topic; learner: a topic another learner generated. */
  readonly source: "catalog" | "learner";
  readonly level: number | null;
  readonly score: number;
  readonly exact: boolean;
}

/**
 * SQL: true when catalog topic `ct` has a staff approval for under-13 use for its current content
 * hash (content_reviews kind catalog_topic).
 */
export function reviewedForUnder13(alias: "ct") {
  const ct = sql.raw(alias);
  return sql`EXISTS (
    SELECT 1 FROM content_reviews r
    WHERE r.kind = 'catalog_topic' AND r.content_id = ${ct}.slug
      AND r.content_hash = ${ct}.content_hash AND r.status = 'approved'
  )`;
}

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as T[];
}

export async function matchTypedTopic(
  db: DbClient,
  params: {
    readonly text: string;
    /** The learner's class (6–12), or null. */
    readonly learnerLevel: number | null;
    readonly tier: TopicTier;
    /** A3: only catalog topics reviewed for under-13 use; never learners' topics. */
    readonly reviewedOnly: boolean;
  },
): Promise<CatalogMatch[]> {
  const query = normaliseTopicQuery(params.text);
  if (query.text.length < 3) return [];
  const q = query.text;
  const result = await db.execute(sql`
    WITH names AS (
      SELECT ct.course_id, c.student_title AS title, c.icon, ct.level, 'catalog' AS source,
        n.name
      FROM catalog_topics ct
      JOIN courses c ON c.id = ct.course_id
      CROSS JOIN LATERAL (
        SELECT ct.title AS name
        UNION ALL SELECT jsonb_array_elements_text(ct.aliases)
      ) n
      WHERE ct.build_status = 'built' AND ct.in_plan AND ct.plan_status <> 'retired'
        AND c.status = 'ready'
        AND (${!params.reviewedOnly} OR ${reviewedForUnder13("ct")})
      UNION ALL
      SELECT c.id, c.student_title, c.icon, t.grade_band, 'learner', t.canonical_title
      FROM course_topics t
      JOIN courses c ON c.id = t.course_id
      WHERE ${!params.reviewedOnly} AND c.status = 'ready' AND c.kind = 'generated'
        AND t.created_from = 'student'
        AND (${params.tier} = 'adult' OR t.policy_tier <> 'adult')
    ),
    normalised AS (
      SELECT *, trim(regexp_replace(
        replace(replace(lower(name), '''', ''), '’', ''), '[^a-z0-9]+', ' ', 'g'
      )) AS norm
      FROM names
    )
    SELECT course_id, title, icon, level, source, name,
      greatest(
        similarity(${q}, norm),
        word_similarity(${q}, norm),
        CASE WHEN length(norm) >= 4 THEN word_similarity(norm, ${q}) ELSE 0 END
      ) AS score
    FROM normalised
    -- pg_trgm's operators (similarity ≥ 0.3, word similarity ≥ 0.6) pick the candidates.
    WHERE ${q} % norm OR ${q} <% norm OR (length(norm) >= 4 AND norm <% ${q})
  `);
  const rows = rowsOf<{
    course_id: string;
    title: string;
    icon: string;
    level: string;
    source: "catalog" | "learner";
    name: string;
    score: number | string;
  }>(result);

  const wanted = query.level ?? params.learnerLevel;
  type Candidate = Omit<CatalogMatch, "exact"> & { readonly exactName: boolean };
  const byCourse = new Map<string, Candidate>();
  for (const r of rows) {
    const level = /^\d+$/.test(r.level) ? Number(r.level) : null;
    let score = Number(r.score);
    if (wanted !== null && level === wanted) score += LEVEL_BONUS;
    if (query.level !== null && level !== null && level !== query.level) score -= LEVEL_PENALTY;
    const exactName = r.source === "catalog" && normaliseTopicQuery(r.name).text === q;
    const prev = byCourse.get(r.course_id);
    byCourse.set(r.course_id, {
      courseId: r.course_id,
      title: r.title,
      icon: r.icon,
      source: r.source,
      level,
      score: Math.max(score, prev?.score ?? -Infinity),
      exactName: exactName || (prev?.exactName ?? false),
    });
  }

  const candidates = [...byCourse.values()];
  const exactNamed = candidates.filter((c) => c.exactName);
  const exactId =
    (query.level !== null
      ? exactNamed.find((c) => c.level === query.level)
      : (exactNamed.find((c) => c.level !== null && c.level === params.learnerLevel) ??
        (exactNamed.length === 1 ? exactNamed[0] : undefined))
    )?.courseId ?? null;

  return candidates
    .filter((c) => c.score >= CLOSE_MIN || c.courseId === exactId)
    .map((c): CatalogMatch => ({
      courseId: c.courseId,
      title: c.title,
      icon: c.icon,
      source: c.source,
      level: c.level,
      score: Number(c.score.toFixed(3)),
      exact: c.courseId === exactId,
    }))
    .sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        b.score - a.score ||
        Number(a.source === "learner") - Number(b.source === "learner") ||
        a.title.localeCompare(b.title),
    )
    .slice(0, MAX_OFFERS);
}
