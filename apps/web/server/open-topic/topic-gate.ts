import {
  buildTopicGatePrompt,
  type LLMProvider,
  scrubPii,
  TOPIC_GATE_PROMPT_VERSION,
  TopicGateDecisionSchema,
} from "@gaps/ai";
import {
  CONCEPTS,
  EXPLORE_CATEGORIES,
  readTierPolicyOptions,
  TOPIC_GATE_MESSAGES,
  TOPIC_GATE_REASON_CODES,
  topicPolicyForTier,
} from "@gaps/content";
import type { GuardrailRecommendation, TopicGateOutcome, TopicTier } from "@gaps/contracts";
import { cohorts, eq, featureFlags, flags, topicChecks, type DbClient } from "@gaps/db";
import { makeId, makeUlid } from "@gaps/domain";
import {
  checkStudentAiPermission,
  createModelCaller,
  type AiDenialReason,
  type ModelCaller,
} from "../ai/gateway";
import { cryptoRng } from "../auth/learner";
import { log } from "../log";
import { getLearnerClassContext } from "../classes/context";
import { namesToScrubFor, resolveLearnerSchool } from "../classes/school";
import { buildGuardrailRecommendations } from "../explore/recommendations";
import { getLearnerTopicTier } from "../explore/tier";
import { getLearnerAudience, restrictedTopicLine } from "../learn/audience";

/** Scrubs personal data from typed topic text and bounds its length before gating (§A13, I5). */
function sanitizeTopic(raw: string): string {
  return scrubPii(raw).replace(/\s+/g, " ").trim().slice(0, 120);
}

export type TopicSafetyGateResult =
  | {
      readonly kind: "gate";
      readonly checkId: string;
      readonly outcome: TopicGateOutcome;
      /** The learner's topic tier the gate judged against (B1). */
      readonly tier: TopicTier;
      readonly canonicalTitle: string | null;
      readonly category?: string | null;
      readonly message: string | null;
      readonly offerSolveWithMe: boolean;
      /** E3.2: up to 3 recommendations after a guardrail line; empty when allowed or safety. */
      readonly recommendations: readonly GuardrailRecommendation[];
    }
  | {
      readonly kind: "denied";
      readonly reason: AiDenialReason;
    }
  | {
      readonly kind: "provider_error";
      readonly reason: string;
    };

export interface TopicGateDeps {
  readonly caller?: ModelCaller;
  readonly provider?: LLMProvider;
  readonly now?: () => Date;
  readonly env?: Record<string, string | undefined>;
}

const SAFETY_CATEGORY_RE = /self[-_]?harm|violence/i;

function isSolveEnabledFlagValue(value: unknown): boolean {
  if (value === false) return false;
  if (
    typeof value === "object" &&
    value !== null &&
    (value as { enabled?: unknown }).enabled === false
  ) {
    return false;
  }
  return true;
}

async function canLearnerUseSolveWithMe(
  studentId: string,
  cohortId: string | null,
  db: DbClient,
  env: Record<string, string | undefined>,
): Promise<boolean> {
  if (!cohortId) return false;
  // Provisioned class learners only (class join amendment: self-joined learners' own rules have none).
  if ((await getLearnerClassContext(studentId, db)).kind !== "provisioned") return false;
  const envFlag = env.FEATURE_SOLVE_WITH_ME?.trim().toLowerCase();
  if (envFlag === "false" || envFlag === "0") return false;

  const [globalFlag] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "solve_enabled_global"))
    .limit(1);
  if (globalFlag && !isSolveEnabledFlagValue(globalFlag.value)) return false;

  const [cohort] = await db
    .select({ solveEnabled: cohorts.solveEnabled })
    .from(cohorts)
    .where(eq(cohorts.id, cohortId))
    .limit(1);
  return Boolean(cohort?.solveEnabled);
}

async function recordTopicCheckRow(
  db: DbClient,
  checkId: string,
  outcome: TopicGateOutcome,
  canonicalTitle: string | null,
  now: Date,
  tier: TopicTier,
): Promise<void> {
  await db.insert(topicChecks).values({
    id: checkId,
    outcome,
    canonicalTitle: outcome === "allowed" ? canonicalTitle : null,
    tier,
    promptVersion: TOPIC_GATE_PROMPT_VERSION,
    createdAt: now,
  });
}

async function raiseTopicSafetyFlag(
  db: DbClient,
  studentId: string,
  cohortId: string | null,
  checkId: string,
  now: Date,
): Promise<void> {
  await db.insert(flags).values({
    id: makeId("flag", now.getTime(), cryptoRng),
    cohortId,
    studentId,
    kind: "safety",
    sourceType: "topic_gate",
    sourceId: checkId,
    summary: "Topic safety check flagged a potential safety concern.",
    status: "open",
    createdAt: now,
  });
}

/**
 * Screens a learner's typed topic via PII scrub -> provider moderation -> C3 topic gate.
 * Never logs the raw typed topic and never calls the gate model on moderation-flagged text.
 */
export async function runTopicSafetyGate(
  studentId: string,
  rawTopic: string,
  gradeBand: string | number,
  db: DbClient,
  deps: TopicGateDeps = {},
): Promise<TopicSafetyGateResult> {
  const now = (deps.now ?? (() => new Date()))();
  const env = deps.env ?? process.env;

  // Class and school through the active class membership (self-joined learners have no org of
  // their own); the scrubber removes every display name and username in that school.
  const school = await resolveLearnerSchool(studentId, db);
  const knownNames = await namesToScrubFor(studentId, db);
  const scrubbedTopic = scrubPii(sanitizeTopic(rawTopic), knownNames)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  let caller = deps.caller;
  if (!caller) {
    const permission = await checkStudentAiPermission(studentId, db, env);
    if (!permission.allowed) {
      return { kind: "denied", reason: permission.reason };
    }
    caller = createModelCaller({ db, studentId, provider: deps.provider, env });
  }

  const checkId = `tck_${makeUlid(now.getTime(), cryptoRng)}`;
  // B1: the learner's tier picks the policy lists (derived from age, never stored on the learner).
  const tier = await getLearnerTopicTier(studentId, db);
  const policy = topicPolicyForTier(tier, readTierPolicyOptions(env));

  // 1. Provider moderation runs before the gate model; flagged input never reaches gate LLM.
  const modResult = await caller.moderate(scrubbedTopic);
  if (modResult.ok && modResult.flagged) {
    const categories = modResult.categories ?? [];
    const outcome: TopicGateOutcome = categories.some((c) => SAFETY_CATEGORY_RE.test(c))
      ? "safety_concern"
      : "blocked";
    await recordTopicCheckRow(db, checkId, outcome, null, now, tier);
    if (outcome === "safety_concern") {
      await raiseTopicSafetyFlag(db, studentId, school.cohortId, checkId, now);
    }
    log.info("open_topic.gate_moderation_blocked", { checkId, outcome });
    return {
      kind: "gate",
      checkId,
      outcome,
      tier,
      canonicalTitle: null,
      message: TOPIC_GATE_MESSAGES[outcome],
      offerSolveWithMe: false,
      recommendations: await buildGuardrailRecommendations(db, {
        outcome,
        tier,
        queryText: scrubbedTopic,
        restrictedKey: null,
        suggestions: [],
        env,
      }),
    };
  }

  // 2. Call the C3 topic gate model through the ModelCaller.
  const prompt = buildTopicGatePrompt({
    scrubbedText: scrubbedTopic,
    gradeBand: String(gradeBand),
    tier,
    categories: EXPLORE_CATEGORIES,
    curatedConceptIds: CONCEPTS.map((c) => c.id),
    allowed: policy.allowed,
    restricted: policy.restricted,
    restrictedKeys: policy.restrictedKeys,
    blocked: policy.blocked,
    reasonCodes: TOPIC_GATE_REASON_CODES,
  });

  const gateResult = await caller.generate({
    purpose: "topic_gate",
    system: prompt.system,
    input: prompt.input,
    schema: TopicGateDecisionSchema,
    maxOutputTokens: 250,
    timeoutMs: 10000,
  });

  if (!gateResult.ok) {
    if (gateResult.reason === "refused") {
      await recordTopicCheckRow(db, checkId, "blocked", null, now, tier);
      log.info("open_topic.gate_refused", { checkId, outcome: "blocked" });
      return {
        kind: "gate",
        checkId,
        outcome: "blocked",
        tier,
        canonicalTitle: null,
        message: TOPIC_GATE_MESSAGES.blocked,
        offerSolveWithMe: false,
        recommendations: await buildGuardrailRecommendations(db, {
          outcome: "blocked",
          tier,
          queryText: scrubbedTopic,
          restrictedKey: null,
          suggestions: [],
          env,
        }),
      };
    }
    log.warn("open_topic.gate_failed", { checkId, reason: gateResult.reason });
    return { kind: "provider_error", reason: gateResult.reason };
  }

  const outcome = gateResult.value.decision;
  const cleanTitle =
    outcome === "allowed"
      ? scrubPii(gateResult.value.canonicalTitle ?? "", knownNames)
          .trim()
          .slice(0, 120) || "New Topic"
      : null;

  await recordTopicCheckRow(db, checkId, outcome, cleanTitle, now, tier);
  log.info("open_topic.gate_completed", { checkId, outcome });

  if (outcome === "allowed") {
    return {
      kind: "gate",
      checkId,
      outcome,
      tier,
      canonicalTitle: cleanTitle,
      category: gateResult.value.category ?? null,
      message: null,
      offerSolveWithMe: false,
      recommendations: [],
    };
  }

  if (outcome === "safety_concern") {
    await raiseTopicSafetyFlag(db, studentId, school.cohortId, checkId, now);
  }

  const offerSolveWithMe =
    outcome === "not_a_topic"
      ? await canLearnerUseSolveWithMe(studentId, school.cohortId, db, env)
      : false;

  // E3.2: a kind line plus recommendations; the model's suggestions are scrubbed and then screened
  // against the learner's tier before any is shown.
  const recommendations = await buildGuardrailRecommendations(db, {
    outcome,
    tier,
    queryText: scrubbedTopic,
    restrictedKey: gateResult.value.restrictedTopic,
    suggestions: gateResult.value.suggestions.map((t) =>
      scrubPii(t, knownNames).replace(/\s+/g, " ").trim().slice(0, 80),
    ),
    env,
  });

  return {
    kind: "gate",
    checkId,
    outcome,
    tier,
    canonicalTitle: null,
    message:
      outcome === "restricted"
        ? restrictedTopicLine(await getLearnerAudience(studentId, db))
        : TOPIC_GATE_MESSAGES[outcome],
    offerSolveWithMe,
    recommendations,
  };
}
