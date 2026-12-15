import { z } from "zod";
import {
  type AuthorTopicMapInput,
  formatGradeBandForPrompt,
  KNOWLEDGE_TYPES,
  type KnowledgeType,
} from "@gaps/contracts";

export const TOPIC_MAP_PROMPT_VERSION = "map-2.0" as const;

export const TopicMapConceptRawSchema = z.object({
  key: z.string().min(1).max(32),
  title: z.string().min(1).max(120),
  studentTitle: z.string().min(1).max(120),
  objective: z.string().min(1).max(200),
  knowledgeType: z.enum(KNOWLEDGE_TYPES).optional(),
  verifiability: z.enum(["keyed", "open"]).default("open"),
  prerequisites: z.array(z.string().min(1)).default([]),
  minutes: z.union([z.literal(5), z.literal(10), z.literal(15)]).default(10),
});

export type TopicMapConceptNormalized = Omit<
  z.infer<typeof TopicMapConceptRawSchema>,
  "knowledgeType"
> & { readonly knowledgeType: KnowledgeType };

/**
 * Code fallback when knowledgeType is missing or invalid (docs/CONTENT_STANDARD.md §1):
 * procedure if the items are numeric (or the objective verb is calculate/compute/solve),
 * otherwise concept.
 */
export function resolveKnowledgeTypeFallback(
  rawType: unknown,
  options: { readonly hasNumericItems?: boolean; readonly objective?: string } = {},
): KnowledgeType {
  if (typeof rawType === "string" && (KNOWLEDGE_TYPES as readonly string[]).includes(rawType)) {
    return rawType as KnowledgeType;
  }
  if (options.hasNumericItems) return "procedure";
  if (
    options.objective &&
    /\b(?:calculate|compute|solve|simplify|convert|measure|find the (?:sum|product|value|area|perimeter|speed))\b/i.test(
      options.objective,
    )
  ) {
    return "procedure";
  }
  return "concept";
}

export const TopicMapOutputSchema = z.object({
  topic: z.string().min(1).max(140),
  categoryId: z.string().min(1).max(64).optional(),
  icon: z.string().min(1).max(64).optional(),
  concepts: z.array(TopicMapConceptRawSchema).max(15),
});

export type TopicMapConceptRaw = z.infer<typeof TopicMapConceptRawSchema>;
export type TopicMapOutput = z.infer<typeof TopicMapOutputSchema>;

export interface TopicMapPromptParams {
  readonly gradeBand: string | number;
  readonly canonicalTitle: string;
  readonly curatedConceptIds: readonly string[];
  readonly exploreCategoryIds: readonly string[];
  readonly iconIds: readonly string[];
}

/**
 * Builds §C4 Topic Map prompt (map-1.1):
 * extends map-1.0 with mandatory explore categoryId, SVG icon id selection, and §A20.3 level formatting.
 */
export function buildTopicMapPrompt(params: TopicMapPromptParams): {
  readonly version: typeof TOPIC_MAP_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  const levelLabel = formatGradeBandForPrompt(params.gradeBand);
  const system = `You plan a short learning path on one topic for ${levelLabel} learners in India.
Return JSON:
{ "topic": string,
  "categoryId": one of [${params.exploreCategoryIds.join(", ")}],
  "icon": one of [${params.iconIds.join(", ")}],
  "concepts": [ { "key": "c1",
                  "title": string,           // at most 6 words
                  "studentTitle": string,    // at most 6 words, friendly
                  "objective": string,       // starts "I can", at most 15 words
                  "knowledgeType": "procedure" | "concept" | "interpretation" | "skill",
                  "verifiability": "keyed" | "open",
                  "prerequisites": [ "c1" | a curated concept id ],
                  "minutes": 5 | 10 | 15 } ] }
Rules:
- 3 to 10 concepts, ordered first to last. Prerequisites only point to earlier concepts or to curated ids. At most 4 levels deep.
- Tag each concept's "knowledgeType" by reading its "I can ..." objective:
  * "procedure": carries out steps with one right result (tie-breaker verb: calculate/solve).
  * "concept": explains how or why something happens, or what an idea means (tie-breaker verb: explain).
  * "interpretation": reads, judges, or argues from a text, source, case, or data (tie-breaker verb: evaluate).
  * "skill": does something off-screen (tie-breaker verb: make/practise).
  If two fit, the verb decides.
- "categoryId" MUST be one of the listed explore categories and "icon" MUST be one of the listed icon ids.
- Mainstream, well-established knowledge at the level of a school textbook (NCERT where the topic overlaps). Leave out anything disputed, sensitive, graphic or adult. If the topic cannot be taught safely at this level, return { "topic": "<title>", "categoryId": "${params.exploreCategoryIds[0] ?? "how-things-work"}", "icon": "${params.iconIds[0] ?? "compass"}", "concepts": [] }.
- Prefer concepts that can be practised with questions that have one clear answer ("keyed"). Use "open" only for ideas that need explanation or opinion.
- Use a curated concept id from CURATED only when it is a real prerequisite (for example fractions for a recipe-scaling topic). Never invent ids.
CURATED: ${params.curatedConceptIds.join(", ")}`;

  const input = `Topic: ${params.canonicalTitle}`;
  return { version: TOPIC_MAP_PROMPT_VERSION, system, input };
}

/** Type-safe §I14 wrapper taking strictly AuthorTopicMapInput (zero learner fields). */
export function buildAuthorTopicMapPrompt(input: AuthorTopicMapInput): {
  readonly version: typeof TOPIC_MAP_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  return buildTopicMapPrompt(input);
}

export interface TopicMapMetadataValidation {
  readonly ok: boolean;
  readonly categoryIdValid: boolean;
  readonly iconValid: boolean;
  readonly issues: readonly string[];
}

/** Strict validator for map-1.1 explore categoryId and ICON_SET icon fields. */
export function validateTopicMapMetadata(
  raw: { readonly categoryId?: string | null; readonly icon?: string | null },
  options: {
    readonly exploreCategoryIds: ReadonlySet<string>;
    readonly iconIds: ReadonlySet<string>;
  },
): TopicMapMetadataValidation {
  const issues: string[] = [];
  const categoryIdValid =
    typeof raw.categoryId === "string" && options.exploreCategoryIds.has(raw.categoryId);
  if (!categoryIdValid) {
    issues.push(`Invalid explore categoryId: ${String(raw.categoryId ?? "missing")}`);
  }
  const iconValid = typeof raw.icon === "string" && options.iconIds.has(raw.icon);
  if (!iconValid) {
    issues.push(`Invalid icon id: ${String(raw.icon ?? "missing")}`);
  }
  return {
    ok: issues.length === 0,
    categoryIdValid,
    iconValid,
    issues,
  };
}

export interface NormalizedTopicMap {
  readonly topic: string;
  readonly categoryId: string;
  readonly icon: string;
  readonly metadataFallbackUsed: boolean;
  readonly metadataIssues: readonly string[];
  readonly concepts: readonly TopicMapConceptNormalized[];
}

/**
 * Validates and normalizes a C4 map-1.1 response:
 * - Rejects invalid/empty/cyclic concept maps (returns { ok: false }).
 * - Rejects non-explore categoryId or unknown icon, cleanly falling back to the gate's
 *   category and that category's default icon.
 */
export function normalizeTopicMapOutput(
  raw: TopicMapOutput,
  options: {
    readonly exploreCategoryIds: ReadonlySet<string>;
    readonly iconIds: ReadonlySet<string>;
    readonly fallbackCategoryId: string;
    readonly fallbackIcon: string;
    readonly knownCuratedConceptIds: ReadonlySet<string>;
  },
):
  | { readonly ok: true; readonly value: NormalizedTopicMap }
  | { readonly ok: false; readonly reason: string } {
  if (!raw.concepts || raw.concepts.length === 0) {
    return { ok: false, reason: "Topic map returned no concepts" };
  }

  const seenKeys = new Set<string>();
  for (const c of raw.concepts) {
    if (seenKeys.has(c.key)) {
      return { ok: false, reason: `Duplicate concept key '${c.key}'` };
    }
    for (const prereq of c.prerequisites) {
      if (!seenKeys.has(prereq) && !options.knownCuratedConceptIds.has(prereq)) {
        return {
          ok: false,
          reason: `Concept '${c.key}' references invalid or non-earlier prerequisite '${prereq}'`,
        };
      }
    }
    seenKeys.add(c.key);
  }

  const metaCheck = validateTopicMapMetadata(raw, {
    exploreCategoryIds: options.exploreCategoryIds,
    iconIds: options.iconIds,
  });

  return {
    ok: true,
    value: {
      topic: raw.topic.trim(),
      categoryId: metaCheck.categoryIdValid ? raw.categoryId! : options.fallbackCategoryId,
      icon: metaCheck.iconValid ? raw.icon! : options.fallbackIcon,
      metadataFallbackUsed: !metaCheck.ok,
      metadataIssues: metaCheck.issues,
      concepts: raw.concepts.map((c) => ({
        ...c,
        knowledgeType: resolveKnowledgeTypeFallback(c.knowledgeType, {
          objective: c.objective,
        }),
      })),
    },
  };
}

const VALID_CONCEPT_KEY_RE = /^[a-z][a-z0-9_-]{0,31}$/;

/**
 * Enforces §A12 topic map code checks on top of normalizeTopicMapOutput:
 * 3–10 concepts, valid key ids, acyclic DAG ordered first to last, max depth <= 4.
 */
export function validateAuthorTopicMap(
  raw: TopicMapOutput,
  options: {
    readonly exploreCategoryIds: ReadonlySet<string>;
    readonly iconIds: ReadonlySet<string>;
    readonly fallbackCategoryId: string;
    readonly fallbackIcon: string;
    readonly knownCuratedConceptIds: ReadonlySet<string>;
  },
):
  | { readonly ok: true; readonly value: NormalizedTopicMap; readonly maxDepth: number }
  | { readonly ok: false; readonly reason: string; readonly code: string } {
  if (!raw.concepts || raw.concepts.length < 3 || raw.concepts.length > 10) {
    return {
      ok: false,
      code: raw.concepts && raw.concepts.length > 10 ? "map_too_big" : "map_count_invalid",
      reason: `Topic map must contain 3 to 10 concepts (received ${raw.concepts?.length ?? 0})`,
    };
  }

  for (const c of raw.concepts) {
    if (!VALID_CONCEPT_KEY_RE.test(c.key)) {
      return {
        ok: false,
        code: "map_invalid_id",
        reason: `Invalid concept key '${c.key}'`,
      };
    }
  }

  const normalized = normalizeTopicMapOutput(raw, options);
  if (!normalized.ok) {
    return { ok: false, code: "map_cyclic", reason: normalized.reason };
  }

  const localDepth = new Map<string, number>();
  let maxDepth = 1;
  for (const c of normalized.value.concepts) {
    let prereqMax = 0;
    for (const prereq of c.prerequisites) {
      const parentDepth = localDepth.get(prereq);
      if (parentDepth !== undefined && parentDepth > prereqMax) {
        prereqMax = parentDepth;
      }
    }
    const depth = prereqMax + 1;
    localDepth.set(c.key, depth);
    if (depth > maxDepth) {
      maxDepth = depth;
    }
  }

  if (maxDepth > 4) {
    return {
      ok: false,
      code: "map_too_deep",
      reason: `Topic map depth ${maxDepth} exceeds maximum allowed depth of 4`,
    };
  }

  return { ok: true, value: normalized.value, maxDepth };
}
