import { readTierPolicyOptions, suggestionPassesTier, topicPolicyForTier } from "@gaps/content";
import type { GuardrailRecommendation, TopicTier } from "@gaps/contracts";
import { and, courses, eq, restrictedAlternatives, type DbClient } from "@gaps/db";
import { courseAllowedForTier } from "./tier";
import { searchCatalog } from "./search";

/** At most this many recommendations follow a guardrail line (E3.2). */
export const MAX_GUARDRAIL_RECOMMENDATIONS = 3;

/**
 * E3.2 (founder decisions B1, B2): restricted, blocked (not safety) and not_a_topic never get a bare
 * refusal. Up to 3 recommendations, in this order:
 * 1. a staff-written course mapped to the restricted topic (`restricted_alternatives`);
 * 2. otherwise related ready catalog topics from the in-Gaps search (no model call);
 * 3. otherwise up to 3 safe nearby titles from the gate model's `suggestions`, each screened in
 *    code against the learner's tier policy; a tapped one goes through the gate again.
 * `queryText` is the already scrubbed typed text; it is used only for the local search.
 */
export async function buildGuardrailRecommendations(
  db: DbClient,
  params: {
    readonly outcome: "restricted" | "blocked" | "not_a_topic" | "safety_concern";
    readonly tier: TopicTier;
    readonly queryText: string;
    readonly restrictedKey: string | null;
    readonly suggestions: readonly string[];
    readonly env: Record<string, string | undefined>;
  },
): Promise<GuardrailRecommendation[]> {
  if (params.outcome === "safety_concern") return [];
  const options = readTierPolicyOptions(params.env);
  const out: GuardrailRecommendation[] = [];

  // 1. B2: a staff-written course for this restricted topic.
  const keys: readonly string[] = topicPolicyForTier(params.tier, options).restrictedKeys;
  if (
    params.outcome === "restricted" &&
    params.restrictedKey &&
    keys.includes(params.restrictedKey)
  ) {
    const [alt] = await db
      .select({ id: courses.id, title: courses.studentTitle, icon: courses.icon })
      .from(restrictedAlternatives)
      .innerJoin(courses, eq(courses.id, restrictedAlternatives.courseId))
      .where(
        and(
          eq(restrictedAlternatives.restrictedKey, params.restrictedKey),
          eq(courses.status, "ready"),
        ),
      )
      .limit(1);
    if (alt && (await courseAllowedForTier(alt.id, params.tier, db))) {
      out.push({
        kind: "course",
        courseId: alt.id,
        title: alt.title,
        icon: alt.icon,
        source: "staff",
      });
    }
  }

  // 2. Related ready catalog topics, found inside Gaps.
  if (out.length < MAX_GUARDRAIL_RECOMMENDATIONS) {
    const hits = await searchCatalog(db, {
      query: params.queryText,
      tier: params.tier,
      limit: MAX_GUARDRAIL_RECOMMENDATIONS - out.length,
      excludeCourseIds: out.flatMap((r) => (r.kind === "course" ? [r.courseId] : [])),
    });
    for (const h of hits) {
      out.push({
        kind: "course",
        courseId: h.courseId,
        title: h.title,
        icon: h.icon,
        source: "catalog",
      });
    }
  }
  if (out.length > 0) return out.slice(0, MAX_GUARDRAIL_RECOMMENDATIONS);

  // 3. The gate model's nearby titles, only those that pass the tier screen.
  const seen = new Set<string>();
  for (const raw of params.suggestions) {
    const title = raw.replace(/\s+/g, " ").trim();
    const key = title.toLowerCase();
    if (seen.has(key) || !suggestionPassesTier(title, params.tier, options)) continue;
    seen.add(key);
    out.push({ kind: "topic", title, source: "suggestion" });
    if (out.length >= MAX_GUARDRAIL_RECOMMENDATIONS) break;
  }
  return out;
}
