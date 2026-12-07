import { buildTopicGatePrompt, TOPIC_GATE_PROMPT_VERSION, TopicGateDecisionSchema } from "@gaps/ai";
import {
  CONCEPTS,
  EXPLORE_CATEGORIES,
  readTierPolicyOptions,
  TOPIC_GATE_REASON_CODES,
  topicPolicyForTier,
} from "@gaps/content";
import type { TopicTier } from "@gaps/contracts";
import {
  and,
  auditLog,
  courseTopics,
  courses,
  eq,
  inArray,
  not,
  sql,
  type DbClient,
} from "@gaps/db";
import { checkStaffAiPermission, createModelCaller, type ModelCaller } from "../ai/gateway";
import { enqueueJob } from "../intel/jobs";
import { log } from "../log";
import { generateDomainId } from "../session/engine";

/**
 * E3.2 constant monitoring: when the topic gate prompt version changes, every live generated topic
 * (status ready or preparing) is gated again by its canonical title, at the tier that allowed it.
 * Topics that no longer pass are quarantined (status `unavailable`, so no one can open or reuse
 * them). The title is the only input: no learner data reaches the model. Runs in batches; each
 * batch queues the next.
 */
export const REGATE_BATCH_SIZE = 20;

const SYSTEM_ACTOR = "system:topic_regate";

/**
 * Session 15: premade catalog topics (a catalog_topics row) are left out: their titles are
 * syllabus names from content/catalog/plan.csv, checked by the founders, never typed text.
 */
export async function pendingTopics(db: DbClient, limit: number, courseIds?: readonly string[]) {
  return db
    .select({
      courseId: courseTopics.courseId,
      title: courseTopics.canonicalTitle,
      gradeBand: courseTopics.gradeBand,
      tier: courseTopics.policyTier,
    })
    .from(courseTopics)
    .innerJoin(courses, eq(courses.id, courseTopics.courseId))
    .where(
      and(
        inArray(courses.status, ["ready", "preparing"]),
        not(eq(courseTopics.gatedPromptVersion, TOPIC_GATE_PROMPT_VERSION)),
        sql`NOT EXISTS (SELECT 1 FROM catalog_topics ct WHERE ct.course_id = ${courseTopics.courseId})`,
        ...(courseIds ? [inArray(courseTopics.courseId, [...courseIds])] : []),
      ),
    )
    .limit(limit);
}

/** Queues a re-gate run when any live topic last passed an older gate prompt (idempotent per day). */
export async function ensureTopicRegateScheduled(
  db: DbClient,
  now: Date = new Date(),
): Promise<boolean> {
  if ((await pendingTopics(db, 1)).length === 0) return false;
  const res = await enqueueJob(db, {
    kind: "topic_regate",
    payload: { promptVersion: TOPIC_GATE_PROMPT_VERSION },
    dedupeKey: `topic_regate:${TOPIC_GATE_PROMPT_VERSION}:${now.toISOString().slice(0, 10)}`,
  });
  return res.enqueued;
}

export interface RegateBatchResult {
  readonly checked: number;
  readonly quarantined: number;
  readonly skipped: "ai_unavailable" | null;
}

export async function runTopicRegateBatch(
  db: DbClient,
  deps: {
    readonly caller?: ModelCaller;
    readonly env?: Record<string, string | undefined>;
    readonly now?: Date;
    readonly batchSize?: number;
    /** Limits the run to these topics (tests). */
    readonly courseIds?: readonly string[];
  } = {},
): Promise<RegateBatchResult> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  if (!deps.caller && !(await checkStaffAiPermission(db, env))) {
    log.warn("explore.regate.ai_unavailable", { promptVersion: TOPIC_GATE_PROMPT_VERSION });
    return { checked: 0, quarantined: 0, skipped: "ai_unavailable" };
  }
  const caller = deps.caller ?? createModelCaller({ db, env });
  const rows = await pendingTopics(db, deps.batchSize ?? REGATE_BATCH_SIZE, deps.courseIds);
  let quarantined = 0;
  for (const row of rows) {
    const tier: TopicTier = row.tier === "adult" ? "adult" : "under_18";
    const policy = topicPolicyForTier(tier, readTierPolicyOptions(env));
    const prompt = buildTopicGatePrompt({
      scrubbedText: row.title,
      gradeBand: row.gradeBand,
      tier,
      categories: EXPLORE_CATEGORIES,
      curatedConceptIds: CONCEPTS.map((c) => c.id),
      allowed: policy.allowed,
      restricted: policy.restricted,
      restrictedKeys: policy.restrictedKeys,
      blocked: policy.blocked,
      reasonCodes: TOPIC_GATE_REASON_CODES,
    });
    const res = await caller.generate({
      purpose: "topic_gate",
      system: prompt.system,
      input: prompt.input,
      schema: TopicGateDecisionSchema,
      maxOutputTokens: 250,
      timeoutMs: 10000,
    });
    if (!res.ok && res.reason !== "refused") {
      // Not judged (timeout, budget, provider down): the job retries later; the topic stays live.
      throw new Error(`topic regate: gate unavailable (${res.reason})`);
    }
    const passes = res.ok && res.value.decision === "allowed";
    await db.transaction(async (tx) => {
      await tx
        .update(courseTopics)
        .set({ gatedPromptVersion: TOPIC_GATE_PROMPT_VERSION })
        .where(eq(courseTopics.courseId, row.courseId));
      if (!passes) {
        await tx.update(courses).set({ status: "unavailable" }).where(eq(courses.id, row.courseId));
        await tx.insert(auditLog).values({
          id: `aud_${generateDomainId("decision")}`,
          actorId: SYSTEM_ACTOR,
          action: "system.topic_regate.quarantine",
          targetType: "course",
          targetId: row.courseId,
          metadata: {
            promptVersion: TOPIC_GATE_PROMPT_VERSION,
            tier,
            outcome: res.ok ? res.value.decision : "refused",
          },
          createdAt: now,
        });
      }
    });
    if (!passes) {
      quarantined += 1;
      log.warn("explore.regate.quarantined", { courseId: row.courseId, tier });
    }
  }
  return { checked: rows.length, quarantined, skipped: null };
}

/** The `topic_regate` job: one batch, then the next batch is queued while topics remain. */
export async function handleTopicRegateJob(db: DbClient, now: Date = new Date()): Promise<void> {
  const res = await runTopicRegateBatch(db, { now });
  log.info("explore.regate.batch", { ...res, promptVersion: TOPIC_GATE_PROMPT_VERSION });
  if (res.skipped === null && res.checked > 0 && (await pendingTopics(db, 1)).length > 0) {
    await enqueueJob(db, {
      kind: "topic_regate",
      payload: { promptVersion: TOPIC_GATE_PROMPT_VERSION },
      dedupeKey: `topic_regate:${TOPIC_GATE_PROMPT_VERSION}:${now.toISOString()}`,
    });
  }
}
