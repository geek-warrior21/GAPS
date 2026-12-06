import {
  BlindSolverOutputSchema,
  normalizeGradeBand,
  type BlindSolverInput,
  type BlindSolverInputSpec,
} from "@gaps/contracts";
import { resolveTrustRules } from "./trust-settings";
import { buildBlindSolverPrompt, type AuthorPipelineRunner } from "@gaps/ai";
import {
  and,
  attempts,
  contentPacks,
  desc,
  disputes,
  eq,
  flags,
  inArray,
  isNull,
  itemInstances,
  packItems,
  packItemTrustEvents,
  sql,
  type DbClient,
} from "@gaps/db";
import { verifyKeyed, verifyQuantity, type KeyedAnswerSpec } from "@gaps/domain";
import {
  TRUST_RULES,
  trustRuleVersionFor,
  automaticPull,
  computeItemTrustStats,
  graduationBlockers,
  isEvaluationPoint,
  isTrustStatus,
  type ItemTrustStats,
  type RestScore,
  type TrustAnswer,
  type TrustStatus,
} from "@gaps/intelligence";
import { createModelCaller } from "../ai/gateway";
import { log } from "../log";
import { bumpLearnerStateVersion } from "../session/learner-lock";
import { makeIntelId } from "./ids";
import { enqueueJob, type JobRow } from "./jobs";
import { replayStudentConceptsTx } from "./promotion";
import { changePackItemTrust, recordTrustStats, type TrustChangeReason } from "./trust-store";

/**
 * Earned trust jobs (INTELLIGENCE §A20.14, E1.3 and E1.4). No human step anywhere:
 *
 * - `trust_eval` (debounced: every 10th qualifying answer on an item, and nightly) computes the
 *   item's statistics, applies the automatic pulls, and graduates a practice item that meets rule
 *   trust-1.0 once one fresh blind re-check agrees with its key.
 * - `trust_recheck` re-checks the key of a quarantined item with one fresh blind solve from each model in the pair (writer and checker): key
 *   right -> back in service (its disputes marked checked); key wrong -> retired (disputes upheld).
 * - Graduation regrades the item's attempts E2 -> E1; retirement regrades them out of E1. Both
 *   replay beliefs; Sparks and Comeback Cards come only through their idempotent keys, and Sparks
 *   are never deducted.
 *
 * Model calls happen only here, in background jobs, never while handling an attempt (AGENTS #12),
 * and the re-check sees only the item, never learner data (I14).
 */

/**
 * Statuses the statistics apply to. Promoted items are a staff override: their statistics never
 * pull them automatically; a pull condition raises a console flag for staff instead.
 */
const EVALUATED_STATUSES: ReadonlySet<TrustStatus> = new Set([
  "practice",
  "computed",
  "graduated",
  "promoted",
]);

/** Summary of the staff flag raised when a promoted item meets a pull condition. */
export function promotedPullFlagSummary(
  reason: "suspected_wrong_key" | "non_discriminating",
): string {
  return reason === "suspected_wrong_key"
    ? "Promoted item: learners' answers suggest the key may be wrong"
    : "Promoted item: the question does not separate learners who know the concept";
}

/** One open staff flag per promoted item and reason (no class, no learner: staff only). */
async function raiseStaffFlagForPromoted(
  db: DbClient,
  packItemId: string,
  reason: "suspected_wrong_key" | "non_discriminating",
): Promise<boolean> {
  const summary = promotedPullFlagSummary(reason);
  const [open] = await db
    .select({ id: flags.id })
    .from(flags)
    .where(
      and(
        eq(flags.kind, "content_error"),
        eq(flags.sourceType, "pack_item"),
        eq(flags.sourceId, packItemId),
        eq(flags.summary, summary),
        eq(flags.status, "open"),
        isNull(flags.cohortId),
      ),
    )
    .limit(1);
  if (open) return false;
  await db.insert(flags).values({
    id: makeIntelId("flg"),
    cohortId: null,
    studentId: null,
    kind: "content_error",
    sourceType: "pack_item",
    sourceId: packItemId,
    summary,
    status: "open",
  });
  return true;
}

/** Attempt modes outside the qualifying set (E1.3): Boss Battles, Quick Check, diagnostics. */
const NON_QUALIFYING_MODES = ["boss", "quick_check", "diagnostic"] as const;

function qualifyingFilter() {
  return sql`a.assistance_level = 0 AND a.try_no = 1
    AND a.mode NOT IN ('boss', 'quick_check', 'diagnostic')
    AND a.outcome IN ('correct', 'incorrect', 'not_simplified')`;
}

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[];
}

/** Whether an attempt counts toward an item's statistics (E1.3). */
export function isQualifyingAttempt(a: {
  readonly tryNo: number;
  readonly assistance: number;
  readonly mode: string;
  readonly outcome: string;
}): boolean {
  return (
    a.tryNo === 1 &&
    a.assistance === 0 &&
    !(NON_QUALIFYING_MODES as readonly string[]).includes(a.mode) &&
    (a.outcome === "correct" || a.outcome === "incorrect" || a.outcome === "not_simplified")
  );
}

/**
 * Called by the engine after storing a qualifying attempt on a pack item. When this learner's
 * first qualifying answer brings the item to a multiple of 10, enqueue an evaluation (deduped
 * while one is pending, so bursts collapse into one job). Never calls a model.
 */
export async function noteQualifyingAnswer(
  db: DbClient,
  params: { readonly packItemId: string; readonly studentId: string; readonly attemptId: string },
): Promise<void> {
  const [row] = rowsOf<{ learners: number; earlier: boolean }>(
    await db.execute(sql`
      SELECT count(DISTINCT a.student_id)::int AS learners,
             bool_or(a.student_id = ${params.studentId} AND a.id <> ${params.attemptId}) AS earlier
      FROM attempts a
      JOIN item_instances ii ON ii.id = a.item_instance_id
      WHERE ii.pack_item_id = ${params.packItemId} AND ${qualifyingFilter()}
    `),
  );
  if (!row || row.earlier) return;
  if (!isEvaluationPoint(row.learners)) return;
  await enqueueJob(db, {
    kind: "trust_eval",
    payload: { packItemId: params.packItemId },
    dedupeKey: `trust_eval:${params.packItemId}`,
  });
}

/** Each learner's first qualifying answer on the item, and their rest-scores on the concept. */
export async function loadItemEvidence(
  db: DbClient,
  packItemId: string,
  conceptId: string,
): Promise<{ readonly answers: TrustAnswer[]; readonly rest: RestScore[] }> {
  const answerRows = rowsOf<{ student_id: string; outcome: string; raw_answer: string }>(
    await db.execute(sql`
      SELECT DISTINCT ON (a.student_id) a.student_id, a.outcome, a.raw_answer
      FROM attempts a
      JOIN item_instances ii ON ii.id = a.item_instance_id
      WHERE ii.pack_item_id = ${packItemId} AND ${qualifyingFilter()}
      ORDER BY a.student_id, a.created_at, a.id
    `),
  );
  const answers: TrustAnswer[] = answerRows.map((r) => ({
    learnerId: r.student_id,
    correct: r.outcome === "correct",
    response: r.raw_answer.trim(),
  }));
  if (answers.length === 0) return { answers, rest: [] };

  const learnerIds = answers.map((a) => a.learnerId);
  const restRows = rowsOf<{ student_id: string; correct: number; total: number }>(
    await db.execute(sql`
      WITH firsts AS (
        SELECT DISTINCT ON (a.student_id, ii.pack_item_id) a.student_id, a.outcome
        FROM attempts a
        JOIN item_instances ii ON ii.id = a.item_instance_id
        JOIN pack_items pi ON pi.id = ii.pack_item_id
        WHERE pi.concept_id = ${conceptId}
          AND pi.id <> ${packItemId}
          AND a.student_id IN (${sql.join(
            learnerIds.map((id) => sql`${id}`),
            sql`, `,
          )})
          AND ${qualifyingFilter()}
        ORDER BY a.student_id, ii.pack_item_id, a.created_at, a.id
      )
      SELECT student_id,
             count(*) FILTER (WHERE outcome = 'correct')::int AS correct,
             count(*)::int AS total
      FROM firsts
      GROUP BY student_id
    `),
  );
  return {
    answers,
    rest: restRows.map((r) => ({ learnerId: r.student_id, correct: r.correct, total: r.total })),
  };
}

interface StoredItem {
  readonly id: string;
  readonly itemRefId: string;
  readonly conceptId: string;
  readonly kind: string;
  readonly prompt: unknown;
  readonly key: unknown;
  readonly visual: unknown;
  readonly gradeBand: string;
  readonly trustStatus: TrustStatus;
}

async function loadStoredItem(db: DbClient, packItemId: string): Promise<StoredItem | null> {
  const [row] = await db
    .select({
      id: packItems.id,
      itemRefId: packItems.itemRefId,
      conceptId: packItems.conceptId,
      kind: packItems.kind,
      prompt: packItems.prompt,
      key: packItems.key,
      visual: packItems.visual,
      gradeBand: contentPacks.gradeBand,
      trustStatus: packItems.trustStatus,
    })
    .from(packItems)
    .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
    .where(eq(packItems.id, packItemId))
    .limit(1);
  if (!row) return null;
  return {
    ...row,
    trustStatus: isTrustStatus(row.trustStatus) ? row.trustStatus : "practice",
  };
}

type Segment = { readonly t: string; readonly v?: unknown };

function textOf(label: unknown): string {
  if (typeof label === "string") return label;
  if (Array.isArray(label)) {
    return (label as Segment[]).map((s) => (typeof s.v === "string" ? s.v : "")).join("");
  }
  return "";
}

/**
 * Rebuilds the zero-learner blind-solver input from a stored item (I14): its prompt, visual and
 * answer format, never its key.
 */
export function blindSolverInputFor(item: StoredItem): BlindSolverInput | null {
  const stored = (item.prompt ?? {}) as { segments?: Segment[]; input?: Record<string, unknown> };
  const segments = stored.segments ?? [];
  const input = stored.input ?? {};
  const blankAt = segments.findIndex((s) => s.t === "blank");
  const promptText = segments
    .map((s) => (s.t === "blank" ? "____" : typeof s.v === "string" ? s.v : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
  if (!promptText) return null;

  const options = (key: string) =>
    ((input[key] as Array<{ id: string; label: unknown }> | undefined) ?? []).map((o) => ({
      id: o.id,
      label: textOf(o.label),
    }));

  let inputSpec: BlindSolverInputSpec;
  switch (item.kind) {
    case "choice":
    case "multi_select":
    case "order":
      inputSpec = { kind: item.kind, options: options("choices") };
      break;
    case "match":
      inputSpec = {
        kind: "match",
        leftItems: options("leftItems"),
        rightOptions: options("rightOptions"),
      };
      break;
    case "cloze": {
      const before = blankAt > 0 ? textOf(segments.slice(0, blankAt)) : "";
      const after = blankAt >= 0 ? textOf(segments.slice(blankAt + 1)) : "";
      const wordBank = input.wordBank as string[] | undefined;
      inputSpec = {
        kind: "cloze",
        before,
        after,
        ...(wordBank ? { wordBank } : {}),
        blankCount: typeof input.blankCount === "number" ? input.blankCount : 1,
      };
      break;
    }
    case "quantity":
      inputSpec = { kind: "quantity", acceptedUnits: (input.units as string[] | undefined) ?? [] };
      break;
    default:
      return null;
  }

  return {
    gradeBand: normalizeGradeBand(item.gradeBand),
    itemId: item.itemRefId.slice(0, 40),
    prompt: promptText,
    ...(item.visual ? { visual: item.visual as BlindSolverInput["visual"] } : {}),
    inputSpec,
  };
}

/** Checks a solver's answer against the stored key with the exact verifiers. */
export function matchesStoredKey(key: unknown, answer: unknown): boolean {
  const spec = (key ?? {}) as { kind?: string };
  if (spec.kind === "quantity") {
    const q = key as {
      value: string;
      acceptedUnits: string[];
      interval?: { min: string; max: string };
    };
    const raw =
      typeof answer === "string"
        ? answer
        : answer && typeof answer === "object" && "value" in answer
          ? {
              value: String((answer as { value: unknown }).value ?? ""),
              unit: String((answer as { unit?: unknown }).unit ?? ""),
            }
          : null;
    if (raw === null) return false;
    return (
      verifyQuantity(
        {
          kind: "quantity",
          value: q.value,
          acceptedUnits: q.acceptedUnits,
          ...(q.interval ? { interval: q.interval } : {}),
        },
        raw,
      ).outcome === "correct"
    );
  }
  return verifyKeyed(key as KeyedAnswerSpec, answer).outcome === "correct";
}

export type SolveVerdict = "agrees" | "disagrees" | "unavailable";

/** One fresh blind solve of a stored item; `unavailable` when the model could not be reached. */
async function solveOnce(
  runner: AuthorPipelineRunner,
  item: StoredItem,
  temperature: number,
  purpose: "solve_check" | "solve_check_writer" = "solve_check",
): Promise<SolveVerdict> {
  const input = blindSolverInputFor(item);
  if (!input) return "disagrees";
  const prompt = buildBlindSolverPrompt(input);
  const res = await runner.generate({
    purpose,
    system: prompt.system,
    input: prompt.input,
    schema: BlindSolverOutputSchema,
    maxOutputTokens: 300,
    timeoutMs: 20_000,
    temperature,
  });
  if (!res.ok) return "unavailable";
  if (res.value.ambiguous) return "disagrees";
  return matchesStoredKey(item.key, res.value.answer) ? "agrees" : "disagrees";
}

function defaultRunner(db: DbClient): AuthorPipelineRunner {
  return createModelCaller({ db, env: process.env });
}

/**
 * Moves the attempts on `packItemIds` between grades and replays the affected learners' beliefs
 * (graduation: E2 -> E1; retirement: E1 -> E2). `studentIds` limits it to some learners (class
 * approval). Locks every affected learner first, in a stable order (SPEC §19.8).
 */
export async function regradeItemAttempts(
  db: DbClient,
  params: {
    readonly packItemIds: readonly string[];
    readonly to: "E1" | "E2";
    readonly studentIds?: readonly string[];
  },
): Promise<{
  readonly attemptsRegraded: number;
  readonly pairsReplayed: number;
  readonly sparksGranted: number;
  readonly comebackCardsCreated: number;
}> {
  const none = { attemptsRegraded: 0, pairsReplayed: 0, sparksGranted: 0, comebackCardsCreated: 0 };
  if (params.packItemIds.length === 0) return none;
  if (params.studentIds && params.studentIds.length === 0) return none;
  return db.transaction(async (tx) => {
    const from = params.to === "E1" ? "E2" : "E1";
    const instances = await tx
      .select({ id: itemInstances.id })
      .from(itemInstances)
      .where(inArray(itemInstances.packItemId, [...params.packItemIds]));
    if (instances.length === 0) return none;
    const instanceIds = instances.map((i) => i.id);
    const scope = and(
      inArray(attempts.itemInstanceId, instanceIds),
      eq(attempts.evidenceGrade, from),
      ...(params.studentIds ? [inArray(attempts.studentId, [...params.studentIds])] : []),
    );

    const learners = await tx
      .selectDistinct({ studentId: attempts.studentId })
      .from(attempts)
      .where(scope);
    for (const sid of learners.map((r) => r.studentId).sort()) {
      await bumpLearnerStateVersion(tx, sid);
    }

    const moved = await tx
      .update(attempts)
      .set({ evidenceGrade: params.to })
      .where(scope)
      .returning({ studentId: attempts.studentId, conceptId: attempts.conceptId });
    if (moved.length === 0) return none;

    const pairs = new Map<string, { studentId: string; conceptId: string }>();
    for (const a of moved) pairs.set(`${a.studentId}::${a.conceptId}`, a);
    const replay = await replayStudentConceptsTx(tx, pairs.values());
    return { attemptsRegraded: moved.length, pairsReplayed: pairs.size, ...replay };
  });
}

async function hasUpheldDispute(db: DbClient, packItemId: string): Promise<boolean> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(disputes)
    .where(and(eq(disputes.packItemId, packItemId), eq(disputes.status, "upheld")));
  return (row?.n ?? 0) > 0;
}

export type TrustEvaluation =
  | { readonly outcome: "skipped"; readonly reason: string }
  | {
      readonly outcome: "unchanged";
      readonly stats: ItemTrustStats;
      readonly blockers: readonly string[];
    }
  | {
      readonly outcome: "pulled";
      readonly stats: ItemTrustStats;
      readonly reason: TrustChangeReason;
    }
  | {
      readonly outcome: "flagged";
      readonly stats: ItemTrustStats;
      readonly reason: "suspected_wrong_key" | "non_discriminating";
    }
  | {
      readonly outcome: "graduated";
      readonly stats: ItemTrustStats;
      readonly attemptsRegraded: number;
    };

/** E1.3 / E1.4: one evaluation of one item under the current rule version. */
export async function evaluatePackItemTrust(
  db: DbClient,
  packItemId: string,
  options: { readonly runner?: AuthorPipelineRunner } = {},
): Promise<TrustEvaluation> {
  const item = await loadStoredItem(db, packItemId);
  if (!item) return { outcome: "skipped", reason: "not_found" };
  if (!EVALUATED_STATUSES.has(item.trustStatus)) {
    return { outcome: "skipped", reason: `status_${item.trustStatus}` };
  }

  const evidence = await loadItemEvidence(db, item.id, item.conceptId);
  const stats = computeItemTrustStats(evidence.answers, evidence.rest);
  const rules = resolveTrustRules();

  const pull = automaticPull(stats);
  if (pull && item.trustStatus === "promoted") {
    await recordTrustStats(db, item.id, { ...stats, staffFlag: pull.reason });
    const raised = await raiseStaffFlagForPromoted(db, item.id, pull.reason);
    log.info("intel.trust.promoted_flagged", { packItemId: item.id, reason: pull.reason, raised });
    return { outcome: "flagged", stats, reason: pull.reason };
  }
  if (pull) {
    const reason: TrustChangeReason = pull.reason;
    await db.transaction(async (tx) => {
      await changePackItemTrust(tx as unknown as DbClient, {
        packItemId: item.id,
        to: "quarantined",
        reason,
        stats: { ...stats },
      });
      if (pull.recheck) {
        await enqueueJob(tx as unknown as DbClient, {
          kind: "trust_recheck",
          payload: { packItemId: item.id, cause: reason },
          dedupeKey: `trust_recheck:${item.id}`,
        });
      }
    });
    log.info("intel.trust.pulled", { packItemId: item.id, reason, n: stats.n });
    return { outcome: "pulled", stats, reason };
  }

  const blockers =
    item.trustStatus === "practice"
      ? graduationBlockers(stats, { upheldDispute: await hasUpheldDispute(db, item.id) }, rules)
      : ["not_in_practice"];
  if (blockers.length > 0) {
    await recordTrustStats(db, item.id, { ...stats, blockers });
    return { outcome: "unchanged", stats, blockers };
  }

  // Rule trust-1.0's last condition: one fresh blind re-check by the checker model agrees.
  const verdict = await solveOnce(options.runner ?? defaultRunner(db), item, 0.3);
  if (verdict !== "agrees") {
    await recordTrustStats(db, item.id, { ...stats, blockers: [`recheck_${verdict}`] });
    return { outcome: "unchanged", stats, blockers: [`recheck_${verdict}`] };
  }

  const changed = await db.transaction(async (tx) =>
    changePackItemTrust(tx as unknown as DbClient, {
      packItemId: item.id,
      to: "graduated",
      reason: "graduated",
      stats: { ...stats, recheck: "agrees" },
      ruleVersion: trustRuleVersionFor(rules),
    }),
  );
  if (!changed.changed) return { outcome: "unchanged", stats, blockers: ["status_changed"] };
  const regrade = await regradeItemAttempts(db, { packItemIds: [item.id], to: "E1" });
  log.info("intel.trust.graduated", {
    packItemId: item.id,
    n: stats.n,
    attemptsRegraded: regrade.attemptsRegraded,
  });
  return { outcome: "graduated", stats, attemptsRegraded: regrade.attemptsRegraded };
}

/** The status a quarantined item returns to: the one it had before it was quarantined. */
async function statusBeforeQuarantine(db: DbClient, packItemId: string): Promise<TrustStatus> {
  const [row] = await db
    .select({ from: packItemTrustEvents.fromStatus })
    .from(packItemTrustEvents)
    .where(
      and(
        eq(packItemTrustEvents.packItemId, packItemId),
        eq(packItemTrustEvents.toStatus, "quarantined"),
      ),
    )
    .orderBy(desc(packItemTrustEvents.createdAt), desc(packItemTrustEvents.id))
    .limit(1);
  const from = row?.from;
  if (from && isTrustStatus(from) && from !== "quarantined" && from !== "retired") return from;
  return "practice";
}

export type RecheckOutcome =
  | { readonly outcome: "skipped"; readonly reason: string }
  | {
      readonly outcome: "key_right";
      readonly restoredTo: TrustStatus;
      readonly disputesChecked: number;
    }
  | {
      readonly outcome: "key_wrong";
      readonly attemptsRegraded: number;
      readonly disputesUpheld: number;
    };

/**
 * E1.4: re-checks a quarantined item's key with one fresh blind solve from each model in the pair:
 * the checker (`solve_check`) and the writer (`solve_check_writer`). Key right only when both
 * return the key with no ambiguity; both agreeing on another answer, disagreeing with each other,
 * or either flagging ambiguity retires it. A model that cannot be reached leaves the item
 * quarantined and the job retries.
 */
export async function recheckPackItemKey(
  db: DbClient,
  packItemId: string,
  options: { readonly runner?: AuthorPipelineRunner; readonly cause?: string } = {},
): Promise<RecheckOutcome> {
  const item = await loadStoredItem(db, packItemId);
  if (!item) return { outcome: "skipped", reason: "not_found" };
  if (item.trustStatus !== "quarantined") {
    return { outcome: "skipped", reason: `status_${item.trustStatus}` };
  }

  const runner = options.runner ?? defaultRunner(db);
  const verdicts = [
    await solveOnce(runner, item, 0.1, "solve_check"),
    await solveOnce(runner, item, 0.1, "solve_check_writer"),
  ];
  if (verdicts.includes("unavailable")) {
    throw new Error(`Key re-check for ${packItemId} could not reach the model`);
  }
  const keyRight = verdicts.every((v) => v === "agrees");
  const stats = {
    cause: options.cause ?? null,
    solves: { checker: verdicts[0], writer: verdicts[1] },
  };
  const now = new Date();

  if (keyRight) {
    const restoredTo = await statusBeforeQuarantine(db, item.id);
    const disputesChecked = await db.transaction(async (tx) => {
      await changePackItemTrust(tx as unknown as DbClient, {
        packItemId: item.id,
        to: restoredTo,
        reason: "recheck_key_right",
        stats,
        now,
      });
      const marked = await tx
        .update(disputes)
        .set({ status: "checked", checkedAt: now })
        .where(and(eq(disputes.packItemId, item.id), eq(disputes.status, "open")))
        .returning({ id: disputes.id });
      return marked.length;
    });
    log.info("intel.trust.recheck_key_right", { packItemId: item.id, restoredTo });
    return { outcome: "key_right", restoredTo, disputesChecked };
  }

  const disputesUpheld = await db.transaction(async (tx) => {
    await changePackItemTrust(tx as unknown as DbClient, {
      packItemId: item.id,
      to: "retired",
      reason: "recheck_key_wrong",
      stats,
      now,
    });
    const marked = await tx
      .update(disputes)
      .set({ status: "upheld", checkedAt: now })
      .where(and(eq(disputes.packItemId, item.id), eq(disputes.status, "open")))
      .returning({ id: disputes.id });
    return marked.length;
  });
  // A retired item never produces E1 (I21): move every E1 attempt on it out and replay.
  const regrade = await regradeItemAttempts(db, { packItemIds: [item.id], to: "E2" });
  log.info("intel.trust.recheck_key_wrong", {
    packItemId: item.id,
    attemptsRegraded: regrade.attemptsRegraded,
  });
  return { outcome: "key_wrong", attemptsRegraded: regrade.attemptsRegraded, disputesUpheld };
}

/** The next nightly run: 02:00 Asia/Kolkata (20:30 UTC) after `now`. */
export function nextNightlyRun(now: Date): Date {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 20, 30, 0, 0),
  );
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** Makes sure the next nightly trust run is queued (idempotent per night). */
export async function ensureTrustNightlyScheduled(
  db: DbClient,
  now: Date = new Date(),
): Promise<void> {
  const runAfter = nextNightlyRun(now);
  await enqueueJob(db, {
    kind: "trust_nightly",
    payload: {},
    dedupeKey: `trust_nightly:${runAfter.toISOString().slice(0, 10)}`,
    runAfter,
  });
}

/**
 * The nightly run: an evaluation for every evaluated item with at least as many qualifying
 * learners as the smallest pull needs, a re-check for every item still quarantined by disputes or
 * a suspected wrong key without a pending re-check, then the next night is queued.
 */
export async function runTrustNightly(
  db: DbClient,
  now: Date = new Date(),
): Promise<{
  readonly evaluationsQueued: number;
  readonly rechecksQueued: number;
}> {
  const minAnswers = Math.min(
    TRUST_RULES.pulls.wrongKeyMinAnswers,
    resolveTrustRules().graduation.minAnswers,
  );
  const due = rowsOf<{ id: string }>(
    await db.execute(sql`
      SELECT ii.pack_item_id AS id
      FROM attempts a
      JOIN item_instances ii ON ii.id = a.item_instance_id
      JOIN pack_items pi ON pi.id = ii.pack_item_id
      WHERE pi.trust_status IN ('practice', 'computed', 'graduated', 'promoted')
        AND ${qualifyingFilter()}
      GROUP BY ii.pack_item_id
      HAVING count(DISTINCT a.student_id) >= ${minAnswers}
    `),
  );
  let evaluationsQueued = 0;
  for (const { id } of due) {
    const r = await enqueueJob(db, {
      kind: "trust_eval",
      payload: { packItemId: id },
      dedupeKey: `trust_eval:${id}`,
    });
    if (r.enqueued) evaluationsQueued += 1;
  }

  const stuck = rowsOf<{ id: string; reason: string }>(
    await db.execute(sql`
      SELECT DISTINCT ON (pi.id) pi.id, e.reason
      FROM pack_items pi
      JOIN pack_item_trust_events e ON e.pack_item_id = pi.id AND e.to_status = 'quarantined'
      WHERE pi.trust_status = 'quarantined'
      ORDER BY pi.id, e.created_at DESC, e.id DESC
    `),
  ).filter((r) =>
    ["disputes", "teacher_report", "staff_report", "suspected_wrong_key"].includes(r.reason),
  );
  let rechecksQueued = 0;
  for (const { id, reason } of stuck) {
    const r = await enqueueJob(db, {
      kind: "trust_recheck",
      payload: { packItemId: id, cause: reason },
      dedupeKey: `trust_recheck:${id}`,
    });
    if (r.enqueued) rechecksQueued += 1;
  }

  await ensureTrustNightlyScheduled(db, now);
  log.info("intel.trust.nightly", { evaluationsQueued, rechecksQueued });
  return { evaluationsQueued, rechecksQueued };
}

function packItemIdOf(job: JobRow): string {
  const payload = (job.payload ?? {}) as Record<string, unknown>;
  if (typeof payload.packItemId !== "string") {
    throw new Error(`Invalid ${job.kind} job payload for job ${job.id}`);
  }
  return payload.packItemId;
}

export async function handleTrustEvalJob(db: DbClient, job: JobRow): Promise<void> {
  await evaluatePackItemTrust(db, packItemIdOf(job));
}

export async function handleTrustRecheckJob(db: DbClient, job: JobRow): Promise<void> {
  const cause = (job.payload as Record<string, unknown> | null)?.cause;
  await recheckPackItemKey(db, packItemIdOf(job), {
    ...(typeof cause === "string" ? { cause } : {}),
  });
}

export async function handleTrustNightlyJob(db: DbClient): Promise<void> {
  await runTrustNightly(db);
}

/** Items quarantined for a re-check cause: re-checked automatically (used by disputes). */
export async function enqueueKeyRecheck(
  db: DbClient,
  packItemId: string,
  cause: TrustChangeReason,
): Promise<void> {
  await enqueueJob(db, {
    kind: "trust_recheck",
    payload: { packItemId, cause },
    dedupeKey: `trust_recheck:${packItemId}`,
  });
}
