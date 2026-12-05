import { pathToFileURL } from "node:url";
import { CONCEPTS, SCIENCE_CONCEPTS } from "@gaps/content";
import type { AttemptMode, MoveFamily } from "@gaps/contracts/intel";
import {
  type AssistanceLevel,
  type CheckedAttempt,
  type ConceptId,
  replayBeliefs,
  toPublicBelief,
  parseEvidenceGrade,
} from "@gaps/domain";
import {
  type PedagogyTraceItem,
  type PracticeAttempt,
  mapActionToMoveFamily,
  projectPedagogyStats,
  replayPracticeStatus,
} from "@gaps/intelligence";
import { and, asc, eq, gte } from "drizzle-orm";
import { closeSqlClients, getDb, type DbClient } from "./client";
import { loadRootEnv } from "./env";
import {
  attempts,
  conceptBeliefs,
  concepts as conceptsTable,
  decisionTraces,
  events,
  itemInstances,
  pedagogyStats,
  practiceStatus,
  templates,
} from "./schema";

export interface ReplayVerificationResult {
  readonly studentId: string;
  readonly ok: boolean;
  readonly conceptsChecked: number;
  readonly practiceChecked: number;
  readonly pedagogyChecked: number;
  readonly mismatches: readonly string[];
}

export const SELF_REPORT_MOVE_FAMILY: Readonly<
  Record<"picture" | "everyday" | "steps" | "example" | "hint", MoveFamily>
> = {
  picture: "EXPLAIN_PICTURE",
  everyday: "EXPLAIN_EVERYDAY",
  steps: "EXPLAIN_STEPS",
  example: "WORKED_EXAMPLE",
  hint: "HINT_TEXT",
};

const VALID_ATTEMPT_MODES = new Set<string>([
  "learn",
  "review",
  "explore",
  "quest",
  "boss",
  "quick_check",
  "diagnostic",
  "solve_followup",
]);

function normalizeMode(raw: string | undefined): AttemptMode {
  if (raw && VALID_ATTEMPT_MODES.has(raw)) {
    return raw as AttemptMode;
  }
  return "learn";
}

function normalizeAssistance(raw: number): AssistanceLevel {
  if (raw <= 0) return 0;
  if (raw === 1) return 1;
  if (raw === 2) return 2;
  return 3;
}

export interface ProjectedPedagogyRow {
  readonly unitId: string;
  readonly moveFamily: MoveFamily;
  readonly tried: number;
  readonly success: number;
  readonly selfReportN: number;
}

/**
 * Shared projection builder used by both transactional session tracking and
 * verification replay so incremental writes and full replay always agree.
 */
export function buildPedagogyRowsFromItems(
  items: readonly PedagogyTraceItem[],
  now: Date | string,
  windowDays = 30,
): readonly ProjectedPedagogyRow[] {
  const { stats } = projectPedagogyStats(items, now, windowDays);
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const cutoffMs = nowMs - windowDays * 24 * 60 * 60 * 1000;

  const map = new Map<
    string,
    { unitId: string; moveFamily: MoveFamily; tried: number; success: number; selfReportN: number }
  >();

  for (const row of stats) {
    const key = `${row.unitId}|${row.move}`;
    map.set(key, {
      unitId: row.unitId,
      moveFamily: row.move,
      tried: row.tried,
      success: row.followedByIndependentCorrect,
      selfReportN: 0,
    });
  }

  for (const item of items) {
    if (
      item.kind !== "reflect" ||
      !item.helpedMostChoice ||
      Date.parse(item.at) < cutoffMs ||
      item.mode === "boss" ||
      item.mode === "quick_check"
    ) {
      continue;
    }
    const moveFamily = SELF_REPORT_MOVE_FAMILY[item.helpedMostChoice];
    const key = `${item.unitId}|${moveFamily}`;
    const existing = map.get(key) ?? {
      unitId: item.unitId,
      moveFamily,
      tried: 0,
      success: 0,
      selfReportN: 0,
    };
    existing.selfReportN += 1;
    map.set(key, existing);
  }

  return [...map.values()].sort((a, b) =>
    `${a.unitId}|${a.moveFamily}`.localeCompare(`${b.unitId}|${b.moveFamily}`),
  );
}

/**
 * Extracts deterministic PedagogyTraceItem entries from stored traces, attempts, and events.
 */
export async function loadStudentPedagogyTraceItems(
  studentId: string,
  db: DbClient,
  since?: Date,
): Promise<PedagogyTraceItem[]> {
  const unitByConcept = new Map<string, string>();
  const conceptRows = await db
    .select({ id: conceptsTable.id, chapterId: conceptsTable.chapterId })
    .from(conceptsTable);
  for (const row of conceptRows) {
    unitByConcept.set(row.id, row.chapterId);
  }

  const traceRows = await db
    .select({
      id: decisionTraces.id,
      sessionId: decisionTraces.sessionId,
      context: decisionTraces.context,
      result: decisionTraces.result,
      createdAt: decisionTraces.createdAt,
    })
    .from(decisionTraces)
    .where(
      since
        ? and(eq(decisionTraces.studentId, studentId), gte(decisionTraces.createdAt, since))
        : eq(decisionTraces.studentId, studentId),
    )
    .orderBy(asc(decisionTraces.createdAt), asc(decisionTraces.id));

  const attemptRows = await db
    .select({
      id: attempts.id,
      sessionId: attempts.sessionId,
      stepSeq: attempts.stepSeq,
      conceptId: attempts.conceptId,
      mode: attempts.mode,
      outcome: attempts.outcome,
      assistance: attempts.assistanceLevel,
      evidenceGrade: attempts.evidenceGrade,
      createdAt: attempts.createdAt,
    })
    .from(attempts)
    .where(
      since
        ? and(eq(attempts.studentId, studentId), gte(attempts.createdAt, since))
        : eq(attempts.studentId, studentId),
    )
    .orderBy(asc(attempts.createdAt), asc(attempts.stepSeq), asc(attempts.id));

  const reflectEvents = await db
    .select({
      id: events.id,
      sessionId: events.sessionId,
      payload: events.payload,
      createdAt: events.createdAt,
    })
    .from(events)
    .where(
      since
        ? and(
            eq(events.studentId, studentId),
            eq(events.type, "reflect_submitted"),
            gte(events.createdAt, since),
          )
        : and(eq(events.studentId, studentId), eq(events.type, "reflect_submitted")),
    )
    .orderBy(asc(events.createdAt), asc(events.id));

  interface TaggedItem {
    readonly item: PedagogyTraceItem;
    readonly stepSeq: number;
    readonly kindRank: number;
  }

  const tagged: TaggedItem[] = [];

  for (const row of traceRows) {
    const ctx = (row.context ?? {}) as Record<string, unknown>;
    const res = (row.result ?? {}) as Record<string, unknown>;
    const conceptId =
      typeof ctx.conceptId === "string"
        ? ctx.conceptId
        : typeof res.conceptId === "string"
          ? res.conceptId
          : null;
    const unitId =
      typeof ctx.unitId === "string"
        ? ctx.unitId
        : conceptId
          ? (unitByConcept.get(conceptId) ?? null)
          : null;
    if (!conceptId || !unitId) continue;

    const explicitMove =
      typeof ctx.moveFamily === "string"
        ? (ctx.moveFamily as MoveFamily)
        : typeof res.moveFamily === "string"
          ? (res.moveFamily as MoveFamily)
          : null;
    const action = typeof res.action === "string" ? res.action : "";
    const route = typeof ctx.route === "string" ? ctx.route : undefined;
    const hasVisual = ctx.hasVisual === true || res.hasVisual === true;
    const isAiRephrase = ctx.isAiRephrase === true || res.isAiRephrase === true;

    const moveFamily =
      explicitMove ?? mapActionToMoveFamily(action, { route, hasVisual, isAiRephrase });
    if (!moveFamily) continue;

    const stepSeq = typeof ctx.stepSeq === "number" ? ctx.stepSeq : 0;
    const mode = normalizeMode(typeof ctx.mode === "string" ? ctx.mode : undefined);

    tagged.push({
      stepSeq,
      kindRank: 0,
      item: {
        kind: "move",
        at: row.createdAt.toISOString(),
        seq: stepSeq * 10,
        sessionId: row.sessionId,
        unitId,
        conceptId,
        mode,
        moveFamily,
      },
    });
  }

  for (const row of reflectEvents) {
    if (!row.sessionId) continue;
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const choice = payload.choice as PedagogyTraceItem["helpedMostChoice"] | undefined;
    const conceptId = typeof payload.conceptId === "string" ? payload.conceptId : null;
    const unitId =
      typeof payload.unitId === "string"
        ? payload.unitId
        : conceptId
          ? (unitByConcept.get(conceptId) ?? null)
          : null;
    if (!choice || !(choice in SELF_REPORT_MOVE_FAMILY) || !unitId) continue;
    const stepSeq = typeof payload.stepSeq === "number" ? payload.stepSeq : 0;
    const mode = normalizeMode(typeof payload.mode === "string" ? payload.mode : undefined);

    tagged.push({
      stepSeq,
      kindRank: 1,
      item: {
        kind: "reflect",
        at: row.createdAt.toISOString(),
        seq: stepSeq * 10 + 1,
        sessionId: row.sessionId,
        unitId,
        conceptId: conceptId ?? unitId,
        mode,
        helpedMostChoice: choice,
      },
    });
  }

  for (const row of attemptRows) {
    const unitId = unitByConcept.get(row.conceptId);
    if (!unitId) continue;
    tagged.push({
      stepSeq: row.stepSeq,
      kindRank: 2,
      item: {
        kind: "attempt",
        at: row.createdAt.toISOString(),
        seq: row.stepSeq * 10 + 2,
        sessionId: row.sessionId,
        unitId,
        conceptId: row.conceptId,
        mode: normalizeMode(row.mode),
        outcome: row.outcome as PedagogyTraceItem["outcome"],
        assistance: normalizeAssistance(row.assistance),
        evidenceGrade: parseEvidenceGrade(row.evidenceGrade),
      },
    });
  }

  tagged.sort((a, b) => {
    const msDiff = Date.parse(a.item.at) - Date.parse(b.item.at);
    if (msDiff !== 0) return msDiff;
    if (a.item.sessionId === b.item.sessionId && a.stepSeq !== b.stepSeq) {
      return a.stepSeq - b.stepSeq;
    }
    return a.kindRank - b.kindRank;
  });

  return tagged.map((t, index) => ({ ...t.item, seq: index }));
}

/**
 * The attempts the live engine has folded into stored beliefs. The engine recomputes a concept's
 * belief (and E2 practice status) from all its stored evidence when an item resolves, so a
 * first-try miss whose item has no later attempt is pending: it is counted only once a later
 * attempt on the same concept resolves an item. Pending tries after a concept's last resolving
 * attempt are left out (I8 F2; the R19 browser test pins the live side). Input in time order.
 */
export function withoutPendingTries<
  T extends {
    readonly attemptId: string;
    readonly itemInstanceId: string;
    readonly conceptId: string;
    readonly outcome: string;
    readonly tryNo: number;
  },
>(ordered: readonly T[]): T[] {
  const laterOnItem = new Set<string>();
  const pending = new Set<string>();
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const a = ordered[i]!;
    if (a.outcome === "incorrect" && a.tryNo === 1 && !laterOnItem.has(a.itemInstanceId)) {
      pending.add(a.attemptId);
    }
    laterOnItem.add(a.itemInstanceId);
  }
  const resolvedAfter = new Set<string>();
  const drop = new Set<string>();
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const a = ordered[i]!;
    if (!pending.has(a.attemptId)) resolvedAfter.add(a.conceptId);
    else if (!resolvedAfter.has(a.conceptId)) drop.add(a.attemptId);
  }
  return ordered.filter((a) => !drop.has(a.attemptId));
}

export async function verifyStudentReplay(
  studentId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<ReplayVerificationResult> {
  const mismatches: string[] = [];

  // 1. Fetch all stored attempts for this student with their templateIds & evidence grades
  const storedAttempts = await db
    .select({
      attemptId: attempts.id,
      studentId: attempts.studentId,
      sessionId: attempts.sessionId,
      clientAttemptId: attempts.clientAttemptId,
      itemInstanceId: attempts.itemInstanceId,
      templateId: itemInstances.templateId,
      conceptId: attempts.conceptId,
      mode: attempts.mode,
      outcome: attempts.outcome,
      misconceptionId: attempts.misconceptionId,
      assistance: attempts.assistanceLevel,
      evidenceGrade: attempts.evidenceGrade,
      contentTier: attempts.contentTier,
      tryNo: attempts.tryNo,
      isReview: attempts.isReview,
      verifierVersion: attempts.verifierVersion,
      at: attempts.createdAt,
    })
    .from(attempts)
    .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
    .where(eq(attempts.studentId, studentId))
    .orderBy(asc(attempts.createdAt), asc(attempts.id));

  const checkedAttempts: CheckedAttempt[] = storedAttempts.map((row) => ({
    attemptId: row.attemptId,
    studentId: row.studentId,
    sessionId: row.sessionId,
    clientAttemptId: row.clientAttemptId,
    itemInstanceId: row.itemInstanceId,
    templateId: row.templateId,
    conceptId: row.conceptId as ConceptId,
    mode: row.mode as CheckedAttempt["mode"],
    outcome: row.outcome as CheckedAttempt["outcome"],
    misconceptionId: (row.misconceptionId as CheckedAttempt["misconceptionId"]) ?? undefined,
    assistance: normalizeAssistance(row.assistance),
    tryNo: (row.tryNo === 2 ? 2 : 1) as 1 | 2,
    isReview: row.isReview,
    evidenceGrade: parseEvidenceGrade(row.evidenceGrade),
    contentTier: (row.contentTier as CheckedAttempt["contentTier"]) ?? "T1",
    verifierVersion: "verify-1.0",
    at: row.at.toISOString(),
  }));

  const resolvedAttempts = withoutPendingTries(checkedAttempts);

  // 2. Fetch all stored concept beliefs for this student
  const storedBeliefs = await db
    .select()
    .from(conceptBeliefs)
    .where(eq(conceptBeliefs.studentId, studentId));

  const storedBeliefMap = new Map(storedBeliefs.map((b) => [b.conceptId, b]));

  // 3. For every synced concept across courses (fallback to static catalog if empty), replay E1 beliefs and compare
  const dbConcepts = await db.select({ id: conceptsTable.id }).from(conceptsTable);
  const conceptIds =
    dbConcepts.length > 0
      ? dbConcepts.map((c) => c.id)
      : [...CONCEPTS, ...SCIENCE_CONCEPTS].map((c) => c.id);

  const dbTemplates = await db
    .select({ conceptId: templates.conceptId, id: templates.id })
    .from(templates);
  const templateCountByConcept = new Map<string, number>();
  for (const t of dbTemplates) {
    templateCountByConcept.set(t.conceptId, (templateCountByConcept.get(t.conceptId) ?? 0) + 1);
  }

  // A belief is the replay of its evidence as of its last recompute. The live engine recomputes
  // when an item resolves, so trailing pending tries are not yet in it; a regrade recomputes from
  // all evidence, so they are. Those two replays are the only legitimate states: the stored row
  // must equal one of them (the live one first, for the message). Anything else is a mismatch.
  const pendingByConcept = new Set(
    checkedAttempts.filter((a) => !resolvedAttempts.includes(a)).map((a) => String(a.conceptId)),
  );
  const beliefMismatches = (conceptId: string, from: readonly CheckedAttempt[]): string[] => {
    const out: string[] = [];
    const templatesForConcept = templateCountByConcept.get(conceptId) ?? 3;
    const finalState = replayBeliefs(conceptId as ConceptId, from, { templatesForConcept });
    const publicBelief = toPublicBelief(finalState);
    const stored = storedBeliefMap.get(conceptId);
    if (!stored) {
      if (publicBelief.status !== "not_assessed") {
        out.push(
          `Concept ${conceptId} not found in concept_beliefs table, but replay calculated status "${publicBelief.status}"`,
        );
      }
      return out;
    }
    if (stored.status !== publicBelief.status) {
      out.push(
        `Concept ${conceptId} status mismatch: stored="${stored.status}", replayed="${publicBelief.status}"`,
      );
    }
    const replayedIndCount = finalState.history.filter((a) => a.assistance === 0).length;
    if (stored.independentN !== replayedIndCount) {
      out.push(
        `Concept ${conceptId} independentN mismatch: stored=${stored.independentN}, replayed=${replayedIndCount}`,
      );
    }
    return out;
  };

  for (const conceptId of conceptIds) {
    const live = beliefMismatches(conceptId, resolvedAttempts);
    if (live.length === 0) continue;
    if (
      pendingByConcept.has(conceptId) &&
      beliefMismatches(conceptId, checkedAttempts).length === 0
    ) {
      continue;
    }
    mismatches.push(...live);
  }

  // 4. Verify E2 practice_status projection
  const toPractice = (from: readonly CheckedAttempt[]): PracticeAttempt[] =>
    from
      .filter((a) => a.evidenceGrade === "E2")
      .map((a) => ({
        attemptId: a.attemptId,
        conceptId: a.conceptId,
        itemInstanceId: a.itemInstanceId,
        outcome: a.outcome,
        assistance: a.assistance,
        evidenceGrade: "E2",
        at: a.at,
      }));
  const e2Attempts = toPractice(resolvedAttempts);
  const e2AllAttempts = toPractice(checkedAttempts);

  const storedPractice = await db
    .select()
    .from(practiceStatus)
    .where(eq(practiceStatus.studentId, studentId));
  const storedPracticeMap = new Map(storedPractice.map((r) => [r.conceptId, r]));
  const practiceConcepts = new Set<string>([
    ...e2Attempts.map((a) => a.conceptId),
    ...storedPractice.map((r) => r.conceptId),
  ]);

  for (const conceptId of practiceConcepts) {
    const replayedPractice = replayPracticeStatus(conceptId, e2Attempts, {
      distinctItemsInPack: 3,
    });
    const stored = storedPracticeMap.get(conceptId);
    if (!stored) {
      if (replayedPractice.status !== "unexplored" || replayedPractice.version !== 0) {
        mismatches.push(
          `Practice status ${conceptId} missing in practice_status, replayed="${replayedPractice.status}" v${replayedPractice.version}`,
        );
      }
      continue;
    }
    if (stored.status !== replayedPractice.status || stored.version !== replayedPractice.version) {
      // As for beliefs: a regrade may have folded pending tries in.
      const folded = replayPracticeStatus(conceptId, e2AllAttempts, { distinctItemsInPack: 3 });
      if (
        pendingByConcept.has(conceptId) &&
        stored.status === folded.status &&
        stored.version === folded.version
      ) {
        continue;
      }
      mismatches.push(
        `Practice status ${conceptId} mismatch: stored="${stored.status}" v${stored.version}, replayed="${replayedPractice.status}" v${replayedPractice.version}`,
      );
    }
  }

  // 5. Verify 30-day rolling pedagogy_stats projection
  const windowStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const traceItems = await loadStudentPedagogyTraceItems(studentId, db, windowStart);
  const replayedPedagogy = buildPedagogyRowsFromItems(traceItems, now, 30);
  const replayedPedagogyMap = new Map(
    replayedPedagogy.map((r) => [`${r.unitId}|${r.moveFamily}`, r]),
  );

  const storedPedagogy = await db
    .select()
    .from(pedagogyStats)
    .where(eq(pedagogyStats.studentId, studentId));
  const storedPedagogyMap = new Map(storedPedagogy.map((r) => [`${r.unitId}|${r.moveFamily}`, r]));

  const allPedagogyKeys = new Set<string>([
    ...replayedPedagogyMap.keys(),
    ...storedPedagogyMap.keys(),
  ]);
  for (const key of allPedagogyKeys) {
    const rep = replayedPedagogyMap.get(key);
    const st = storedPedagogyMap.get(key);
    const repTried = rep?.tried ?? 0;
    const repSuccess = rep?.success ?? 0;
    const repSelf = rep?.selfReportN ?? 0;
    const stTried = st?.tried ?? 0;
    const stSuccess = st?.success ?? 0;
    const stSelf = st?.selfReportN ?? 0;
    if (repTried !== stTried || repSuccess !== stSuccess || repSelf !== stSelf) {
      mismatches.push(
        `Pedagogy ${key} mismatch: stored=(${stTried},${stSuccess},${stSelf}), replayed=(${repTried},${repSuccess},${repSelf})`,
      );
    }
  }

  return {
    studentId,
    ok: mismatches.length === 0,
    conceptsChecked: conceptIds.length,
    practiceChecked: practiceConcepts.size,
    pedagogyChecked: allPedagogyKeys.size,
    mismatches,
  };
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  loadRootEnv();
  const studentId = process.argv[2] ?? "stu_01J00000000000000000000001";
  verifyStudentReplay(studentId)
    .then(async (res) => {
      if (res.ok) {
        process.stdout.write(
          `✓ Replay verification passed for student ${studentId}: ${res.conceptsChecked} beliefs, ${res.practiceChecked} practice states, ${res.pedagogyChecked} pedagogy stats match.\n`,
        );
        await closeSqlClients();
        process.exitCode = 0;
      } else {
        process.stderr.write(
          `✗ Replay verification failed for student ${studentId} with ${res.mismatches.length} mismatches:\n`,
        );
        for (const m of res.mismatches) {
          process.stderr.write(`  - ${m}\n`);
        }
        await closeSqlClients();
        process.exitCode = 1;
      }
    })
    .catch(async (err: unknown) => {
      process.stderr.write(
        `✗ Replay check error: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      await closeSqlClients();
      process.exitCode = 1;
    });
}
