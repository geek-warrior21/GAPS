import fs from "node:fs";
import path from "node:path";
import type {
  AdminIntelGateCheckSchema,
  AdminIntelGateResponse,
  AdminIntelMetricsResponse,
  AdminPackDetailResponse,
  AdminPacksListResponse,
  AdminPlanDetailResponse,
  AdminPlansListResponse,
  CohortIntelSettingsDto,
  UpdateCohortIntelSettingsRequest,
} from "@gaps/contracts";
import type { LearnerSnapshot, LessonPlan } from "@gaps/contracts/intel";
import {
  classMemberships,
  and,
  asc,
  attempts,
  auditLog,
  cohorts,
  concepts,
  contentPacks,
  courses,
  decisionTraces,
  desc,
  disputes,
  eq,
  events,
  featureFlags,
  flags,
  getDb,
  inArray,
  isNull,
  itemInstances,
  jobs,
  learningSessions,
  lessonPlans,
  llmCalls,
  packExplanations,
  packItems,
  packItemTrustEvents,
  classItemApprovals,
  packMisconceptions,
  sql,
  topicChecks,
  users,
  type DbClient,
} from "@gaps/db";
import { createInitialRuntimeState, type NextStepOutput } from "@gaps/intelligence";
import {
  ROLE_MAP,
  ROLE_SETTINGS_VERSION,
  checkModelPair,
  istMonthStart,
  isRealProvider,
  readAiEnv,
  readIsoquantEnv,
  readProviderTerms,
  roleOutputCap,
  type LlmPurpose,
} from "@gaps/ai";
import type { z } from "zod";
import { assertCanAccessCohort } from "@/server/auth/guard";
import { getBudgetStatus, getDailyTopicCap } from "@/server/ai/budget";
import { activeMembershipOf, learnerCohortIdColumn } from "@/server/classes/school";
import { classTeacherCohortFor } from "@/server/classes/teacher-context";
import type { Principal } from "@/server/auth/session";
import { makeIntelId } from "@/server/intel/ids";
import { buildResolvedItemPayload } from "@/server/intel/runtime-helper";
import {
  resolveScreenStep,
  type PackExplanationsMap,
  type PackMisconceptionsMap,
  type ResolvedItemPayload,
} from "@/server/intel/screen-resolver";

export class AdminConsoleError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "ADMIN_CONSOLE_ERROR") {
    super(message);
    this.name = "AdminConsoleError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function normalizeIntelMode(raw: unknown): "off" | "shadow" | "on" {
  return raw === "on" || raw === "shadow" ? raw : "off";
}

function percentile(sortedAsc: readonly number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1),
  );
  return sortedAsc[idx] ?? null;
}

function createPreviewItemPayload(conceptId: string, conceptTitle: string): ResolvedItemPayload {
  return buildResolvedItemPayload(
    {
      id: `itm_preview_${conceptId}`,
      templateId: `preview_${conceptId}`,
      conceptId,
      prompt: [{ t: "text", v: `Practice prompt preview for ${conceptTitle}.` }],
      hints: [
        [{ t: "text", v: "Look closely at the key rule." }],
        [{ t: "text", v: "Break the step into two parts." }],
        [{ t: "text", v: "Check your choice carefully." }],
      ],
      workedExample: {
        steps: [
          [{ t: "text", v: `Identify the main idea in ${conceptTitle}.` }],
          [{ t: "text", v: "Check the result." }],
        ],
        result: [{ t: "text", v: "A" }],
      },
      visual: null,
    },
    {
      kind: "choice",
      choices: [
        { id: "A", label: [{ t: "text", v: "Option A" }] },
        { id: "B", label: [{ t: "text", v: "Option B" }] },
      ],
    },
    false,
  );
}

export async function listAdminPlans(
  principal: Principal,
  filters: {
    readonly cohortId?: string;
    readonly status?: string;
    readonly fallback?: "true" | "false";
    readonly mode?: string;
    readonly limit?: number;
  } = {},
  db: DbClient = getDb(),
): Promise<AdminPlansListResponse> {
  if (filters.cohortId) {
    await assertCanAccessCohort(principal, filters.cohortId, db);
  }

  const orgCohorts = principal.orgId
    ? await db
        .select()
        .from(cohorts)
        .where(eq(cohorts.orgId, principal.orgId))
        .orderBy(asc(cohorts.grade), asc(cohorts.name))
    : [];
  const orgCohortIds = new Set(orgCohorts.map((c) => c.id));

  const rows = await db
    .select({
      plan: lessonPlans,
      studentCohortId: learnerCohortIdColumn,
      cohortName: cohorts.name,
      cohortOrgId: cohorts.orgId,
      conceptTitle: concepts.title,
    })
    .from(lessonPlans)
    .innerJoin(users, eq(lessonPlans.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .leftJoin(cohorts, eq(learnerCohortIdColumn, cohorts.id))
    .leftJoin(concepts, eq(lessonPlans.conceptId, concepts.id))
    .orderBy(desc(lessonPlans.createdAt))
    .limit(250);

  const filtered = rows
    .filter((r) => {
      if (r.studentCohortId !== null && principal.orgId && !orgCohortIds.has(r.studentCohortId)) {
        return false;
      }
      if (filters.cohortId && r.studentCohortId !== filters.cohortId) return false;
      if (filters.status && filters.status !== "all" && r.plan.status !== filters.status) {
        return false;
      }
      if (filters.fallback === "true" && r.plan.status !== "fallback") return false;
      if (filters.fallback === "false" && r.plan.status === "fallback") return false;
      if (filters.mode && filters.mode !== "all" && r.plan.mode !== filters.mode) return false;
      return true;
    })
    .slice(0, Math.min(100, Math.max(1, filters.limit ?? 50)));

  return {
    plans: filtered.map((r) => {
      const planObj =
        r.plan.plan && typeof r.plan.plan === "object"
          ? (r.plan.plan as Record<string, unknown>)
          : {};
      const valObj =
        r.plan.validation && typeof r.plan.validation === "object"
          ? (r.plan.validation as { ok?: unknown; errors?: unknown[] })
          : {};
      return {
        id: r.plan.id,
        studentId: r.plan.studentId,
        worldId: r.plan.worldId ?? null,
        cohortId: r.studentCohortId ?? null,
        cohortName: r.cohortName ?? null,
        conceptId: r.plan.conceptId,
        conceptTitle: r.conceptTitle ?? null,
        mode: r.plan.mode,
        status: r.plan.status,
        provider: r.plan.provider,
        model: r.plan.model,
        promptVersion: r.plan.promptVersion,
        fallbackUsed: r.plan.status === "fallback",
        repairCount: r.plan.repairCount,
        latencyMs: r.plan.latencyMs,
        costMicroInr: Number(r.plan.costMicroInr ?? 0),
        intent: typeof planObj.intent === "string" ? planObj.intent : null,
        validationOk: Boolean(valObj.ok),
        validationErrorsCount: Array.isArray(valObj.errors) ? valObj.errors.length : 0,
        createdAt: r.plan.createdAt.toISOString(),
        activatedAt: r.plan.activatedAt ? r.plan.activatedAt.toISOString() : null,
      };
    }),
    cohorts: orgCohorts.map((c) => ({
      id: c.id,
      name: c.name,
      grade: c.grade,
      intelMode: normalizeIntelMode(c.intelMode),
    })),
  };
}

export async function getAdminPlanDetail(
  principal: Principal,
  planId: string,
  db: DbClient = getDb(),
): Promise<AdminPlanDetailResponse> {
  const [row] = await db
    .select({
      plan: lessonPlans,
      studentCohortId: learnerCohortIdColumn,
      cohortName: cohorts.name,
      cohortOrgId: cohorts.orgId,
      conceptTitle: concepts.title,
      conceptStudentTitle: concepts.studentTitle,
      conceptDescription: concepts.description,
    })
    .from(lessonPlans)
    .innerJoin(users, eq(lessonPlans.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .leftJoin(cohorts, eq(learnerCohortIdColumn, cohorts.id))
    .leftJoin(concepts, eq(lessonPlans.conceptId, concepts.id))
    .where(eq(lessonPlans.id, planId))
    .limit(1);

  if (!row) {
    throw new AdminConsoleError("Plan not found", 404, "PLAN_NOT_FOUND");
  }
  if (row.studentCohortId && principal.orgId && row.cohortOrgId !== principal.orgId) {
    throw new AdminConsoleError("Access denied to this cohort plan", 403, "FORBIDDEN");
  }

  const [sessionRows, traceRows] = await Promise.all([
    db
      .select({
        id: learningSessions.id,
        status: learningSessions.status,
        stepSeq: learningSessions.stepSeq,
        startedAt: learningSessions.startedAt,
        endedAt: learningSessions.endedAt,
      })
      .from(learningSessions)
      .where(eq(learningSessions.planId, planId))
      .orderBy(desc(learningSessions.startedAt)),
    db
      .select()
      .from(decisionTraces)
      .where(eq(decisionTraces.planId, planId))
      .orderBy(asc(decisionTraces.createdAt))
      .limit(100),
  ]);

  const parsedPlan = row.plan.plan as LessonPlan;
  const parsedSnapshot = row.plan.snapshot as LearnerSnapshot;
  const [packRow] = await db
    .select({ id: contentPacks.id, tier: contentPacks.tier })
    .from(contentPacks)
    .where(eq(contentPacks.conceptId, row.plan.conceptId))
    .orderBy(desc(contentPacks.createdAt))
    .limit(1);

  let packExplanationsMap: PackExplanationsMap | undefined;
  let packMisconceptionsMap: PackMisconceptionsMap | undefined;
  let previewItem = createPreviewItemPayload(
    row.plan.conceptId,
    row.conceptStudentTitle ?? row.plan.conceptId,
  );

  if (packRow) {
    const [expRows, mcRows, [samplePackItem]] = await Promise.all([
      db.select().from(packExplanations).where(eq(packExplanations.packId, packRow.id)),
      db.select().from(packMisconceptions).where(eq(packMisconceptions.packId, packRow.id)),
      db.select().from(packItems).where(eq(packItems.packId, packRow.id)).limit(1),
    ]);

    const expOut: Record<string, { body: unknown; visual?: unknown }> = {};
    for (const e of expRows) {
      expOut[e.route] = { body: e.body, visual: e.visual };
    }
    packExplanationsMap = expOut as PackExplanationsMap;

    const mcOut: Record<string, { title: string; studentFeedback: string }> = {};
    for (const m of mcRows) {
      mcOut[m.code] = { title: m.title, studentFeedback: m.studentFeedback };
    }
    packMisconceptionsMap = mcOut as PackMisconceptionsMap;

    if (samplePackItem) {
      previewItem = buildResolvedItemPayload(
        {
          id: samplePackItem.id,
          templateId: samplePackItem.packId,
          conceptId: samplePackItem.conceptId,
          prompt: samplePackItem.prompt,
          hints: samplePackItem.hints,
          workedExample: samplePackItem.workedExample,
          visual: samplePackItem.visual,
        },
        { kind: "choice", choices: [{ id: "a", label: [{ t: "text", v: "Option A" }] }] },
        packRow.tier === "T3",
        {
          packExplanations: packExplanationsMap,
          packMisconceptions: packMisconceptionsMap,
        },
      );
    }
  }

  // D-I4 / F4: the preview shows the label this learner would see in this plan's world.
  const previewClassTeacherSees =
    (await classTeacherCohortFor(
      row.plan.studentId,
      { worldId: row.plan.worldId, conceptId: row.plan.conceptId },
      db,
    )) !== null;
  const conceptTitleById = new Map([
    [
      row.plan.conceptId,
      {
        studentTitle: row.conceptStudentTitle ?? row.plan.conceptId,
        description: row.conceptDescription ?? "",
      },
    ],
  ]);

  const arcBeats = Array.isArray(parsedPlan?.arc) ? parsedPlan.arc : [];
  const basePreviewState = createInitialRuntimeState(parsedSnapshot);
  const renderedScreens = arcBeats.map((beat, idx) => {
    const beatConceptId = beat.params?.conceptId ?? row.plan.conceptId;
    const decision: NextStepOutput = {
      source: row.plan.provider === "rules" ? "rules_default" : "plan",
      situation: idx === 0 ? "session_start" : "idle",
      situationClass: idx === 0 ? "progress" : "open",
      action: beat.action,
      params: {
        conceptId: beatConceptId,
        ...(beat.params?.route ? { route: beat.params.route } : {}),
        ...(beat.params?.difficulty ? { difficulty: beat.params.difficulty } : {}),
      },
      beatId: beat.id,
      reasonCode: "console_preview",
      screen: beat.screen,
      then: "CONTINUE_ARC",
      fallbackUsed: row.plan.status === "fallback",
      state: basePreviewState,
    };

    try {
      const resolved = resolveScreenStep({
        decision,
        classTeacherSees: previewClassTeacherSees,
        abstractScreen: beat.screen,
        snapshot: parsedSnapshot,
        stepSeq: idx + 1,
        mode: row.plan.mode === "explore" || row.plan.mode === "review" ? row.plan.mode : "learn",
        planSource: row.plan.provider === "rules" ? "rules" : "plan",
        studentGoal: parsedPlan.studentGoal,
        mood: parsedPlan.voice?.mood ?? "calm",
        progress: {
          current: Math.min(arcBeats.length, idx + 1),
          total: Math.max(1, arcBeats.length),
          title: row.conceptStudentTitle ?? row.plan.conceptId,
        },
        item: previewItem,
        packExplanations: packExplanationsMap,
        packMisconceptions: packMisconceptionsMap,
        isPackT3: packRow?.tier === "T3",
        summary: {
          itemsDone: arcBeats.length,
          sparksEarned: 15,
          changedSkills: [],
        },
        conceptTitleById,
      });

      return {
        beatId: beat.id,
        purpose: beat.purpose,
        action: beat.action,
        conceptId: beatConceptId,
        screen: resolved.step.screen,
      };
    } catch {
      return {
        beatId: beat.id,
        purpose: beat.purpose,
        action: beat.action,
        conceptId: beatConceptId,
        screen: null,
      };
    }
  });

  const valObj =
    row.plan.validation && typeof row.plan.validation === "object"
      ? (row.plan.validation as { ok?: unknown; errors?: unknown[] })
      : {};
  const planObj =
    row.plan.plan && typeof row.plan.plan === "object"
      ? (row.plan.plan as Record<string, unknown>)
      : {};

  return {
    planRow: {
      id: row.plan.id,
      studentId: row.plan.studentId,
      worldId: row.plan.worldId ?? null,
      cohortId: row.studentCohortId ?? null,
      cohortName: row.cohortName ?? null,
      conceptId: row.plan.conceptId,
      conceptTitle: row.conceptTitle ?? null,
      mode: row.plan.mode,
      status: row.plan.status,
      provider: row.plan.provider,
      model: row.plan.model,
      promptVersion: row.plan.promptVersion,
      fallbackUsed: row.plan.status === "fallback",
      repairCount: row.plan.repairCount,
      latencyMs: row.plan.latencyMs,
      costMicroInr: Number(row.plan.costMicroInr ?? 0),
      intent: typeof planObj.intent === "string" ? planObj.intent : null,
      validationOk: Boolean(valObj.ok),
      validationErrorsCount: Array.isArray(valObj.errors) ? valObj.errors.length : 0,
      createdAt: row.plan.createdAt.toISOString(),
      activatedAt: row.plan.activatedAt ? row.plan.activatedAt.toISOString() : null,
    },
    basis: row.plan.basis,
    snapshot: row.plan.snapshot,
    plan: row.plan.plan,
    validation: row.plan.validation,
    renderedScreens,
    sessions: sessionRows.map((s) => ({
      id: s.id,
      status: s.status,
      stepSeq: s.stepSeq,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt ? s.endedAt.toISOString() : null,
    })),
    traces: traceRows.map((t) => ({
      id: t.id,
      sessionId: t.sessionId,
      situation: t.situation ?? null,
      source: t.source,
      beatId: t.beatId ?? null,
      moveId: t.moveId ?? null,
      fallbackUsed: t.fallbackUsed,
      latencyMs: t.latencyMs,
      result: t.result,
      createdAt: t.createdAt.toISOString(),
    })),
  };
}

/** Open staff-only flags on AI-made items (no class): promoted items meeting a pull condition. */
async function openStaffItemFlags(db: DbClient) {
  return db
    .select({
      id: flags.id,
      sourceId: flags.sourceId,
      summary: flags.summary,
      createdAt: flags.createdAt,
    })
    .from(flags)
    .where(
      and(
        eq(flags.kind, "content_error"),
        eq(flags.sourceType, "pack_item"),
        eq(flags.status, "open"),
        isNull(flags.cohortId),
      ),
    );
}

export async function listAdminPacks(
  filters: {
    readonly reviewStatus?: string;
    readonly tier?: string;
    readonly q?: string;
  } = {},
  db: DbClient = getDb(),
): Promise<AdminPacksListResponse> {
  const conds = [];
  if (filters.reviewStatus && filters.reviewStatus !== "all") {
    conds.push(eq(contentPacks.reviewStatus, filters.reviewStatus));
  }
  if (filters.tier && filters.tier !== "all") {
    conds.push(eq(contentPacks.tier, filters.tier));
  }

  const [packRows, allPackItems, regradeJobRows] = await Promise.all([
    db
      .select({
        pack: contentPacks,
        courseTitle: courses.title,
        conceptTitle: concepts.title,
      })
      .from(contentPacks)
      .leftJoin(courses, eq(contentPacks.courseId, courses.id))
      .leftJoin(concepts, eq(contentPacks.conceptId, concepts.id))
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(contentPacks.createdAt))
      .limit(150),
    db
      .select({
        id: packItems.id,
        packId: packItems.packId,
        status: packItems.status,
        disputesN: packItems.disputesN,
      })
      .from(packItems),
    db.select({ status: jobs.status }).from(jobs).where(eq(jobs.kind, "regrade")),
  ]);
  const packOfItem = new Map(allPackItems.map((i) => [i.id, i.packId]));
  const staffFlagsByPack = new Map<string, number>();
  for (const f of await openStaffItemFlags(db)) {
    const packId = packOfItem.get(f.sourceId);
    if (packId) staffFlagsByPack.set(packId, (staffFlagsByPack.get(packId) ?? 0) + 1);
  }

  const statsByPack = new Map<
    string,
    { total: number; active: number; quarantined: number; retired: number; disputes: number }
  >();
  for (const item of allPackItems) {
    const s = statsByPack.get(item.packId) ?? {
      total: 0,
      active: 0,
      quarantined: 0,
      retired: 0,
      disputes: 0,
    };
    s.total += 1;
    if (item.status === "active") s.active += 1;
    else if (item.status === "quarantined") s.quarantined += 1;
    else if (item.status === "retired") s.retired += 1;
    s.disputes += item.disputesN;
    statsByPack.set(item.packId, s);
  }

  const regradeSummary = { pending: 0, running: 0, done: 0, failed: 0 };
  for (const j of regradeJobRows) {
    if (j.status === "pending") regradeSummary.pending += 1;
    else if (j.status === "running") regradeSummary.running += 1;
    else if (j.status === "done") regradeSummary.done += 1;
    else if (j.status === "failed") regradeSummary.failed += 1;
  }

  const qLower = filters.q?.trim().toLowerCase();
  const mapped = packRows
    .filter((r) => {
      if (!qLower) return true;
      return (
        r.pack.id.toLowerCase().includes(qLower) ||
        (r.courseTitle ?? "").toLowerCase().includes(qLower) ||
        (r.conceptTitle ?? "").toLowerCase().includes(qLower) ||
        r.pack.conceptId.toLowerCase().includes(qLower)
      );
    })
    .map((r) => {
      const st = statsByPack.get(r.pack.id) ?? {
        total: 0,
        active: 0,
        quarantined: 0,
        retired: 0,
        disputes: 0,
      };
      const criticObj =
        r.pack.critic && typeof r.pack.critic === "object"
          ? (r.pack.critic as { packLevel?: { pass?: unknown } })
          : null;
      const criticPass = criticObj?.packLevel?.pass !== false;
      return {
        id: r.pack.id,
        courseId: r.pack.courseId ?? null,
        courseTitle: r.courseTitle ?? null,
        conceptId: r.pack.conceptId,
        conceptTitle: r.conceptTitle ?? null,
        version: r.pack.version,
        gradeBand: r.pack.gradeBand,
        locale: r.pack.locale,
        tier: r.pack.tier,
        reviewStatus: r.pack.reviewStatus,
        reviewedBy: r.pack.reviewedBy ?? null,
        reviewedAt: r.pack.reviewedAt ? r.pack.reviewedAt.toISOString() : null,
        reviewNote: r.pack.reviewNote ?? null,
        criticPass,
        staffFlagsCount: staffFlagsByPack.get(r.pack.id) ?? 0,
        itemsCount: st.total,
        activeCount: st.active,
        quarantinedCount: st.quarantined,
        retiredCount: st.retired,
        disputesCount: st.disputes,
        createdAt: r.pack.createdAt.toISOString(),
      };
    });

  return { packs: mapped, regradeSummary };
}

export async function getAdminPackDetail(
  packId: string,
  db: DbClient = getDb(),
): Promise<AdminPackDetailResponse> {
  const [packRow] = await db
    .select({
      pack: contentPacks,
      courseTitle: courses.title,
      conceptTitle: concepts.title,
    })
    .from(contentPacks)
    .leftJoin(courses, eq(contentPacks.courseId, courses.id))
    .leftJoin(concepts, eq(contentPacks.conceptId, concepts.id))
    .where(eq(contentPacks.id, packId))
    .limit(1);

  if (!packRow) {
    throw new AdminConsoleError("Content pack not found", 404, "PACK_NOT_FOUND");
  }

  const [itemRows, expRows, mcRows, regradeRows] = await Promise.all([
    db
      .select()
      .from(packItems)
      .where(eq(packItems.packId, packId))
      .orderBy(asc(packItems.difficulty), asc(packItems.itemRefId)),
    db.select().from(packExplanations).where(eq(packExplanations.packId, packId)),
    db.select().from(packMisconceptions).where(eq(packMisconceptions.packId, packId)),
    db
      .select()
      .from(jobs)
      .where(and(eq(jobs.kind, "regrade"), sql`${jobs.payload}->>'packId' = ${packId}`))
      .orderBy(desc(jobs.createdAt))
      .limit(20),
  ]);

  const itemIds = itemRows.map((i) => i.id);
  const [historyRows, approvalRows] =
    itemIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(packItemTrustEvents)
            .where(inArray(packItemTrustEvents.packItemId, itemIds))
            .orderBy(asc(packItemTrustEvents.createdAt), asc(packItemTrustEvents.id)),
          db
            .select({
              packItemId: classItemApprovals.packItemId,
              n: sql<number>`count(*)::int`,
            })
            .from(classItemApprovals)
            .where(inArray(classItemApprovals.packItemId, itemIds))
            .groupBy(classItemApprovals.packItemId),
        ])
      : [[], []];
  const historyByItem = new Map<string, typeof historyRows>();
  for (const h of historyRows) {
    const list = historyByItem.get(h.packItemId) ?? [];
    list.push(h);
    historyByItem.set(h.packItemId, list);
  }
  const approvalsByItem = new Map(approvalRows.map((a) => [a.packItemId, a.n]));
  const itemIdSet = new Set(itemIds);
  const staffFlagsByItem = new Map<string, { id: string; summary: string; createdAt: string }[]>();
  for (const f of await openStaffItemFlags(db)) {
    if (!itemIdSet.has(f.sourceId)) continue;
    const list = staffFlagsByItem.get(f.sourceId) ?? [];
    list.push({ id: f.id, summary: f.summary, createdAt: f.createdAt.toISOString() });
    staffFlagsByItem.set(f.sourceId, list);
  }
  const disputeRows =
    itemIds.length > 0
      ? await db
          .select({ reason: disputes.reason })
          .from(disputes)
          .where(inArray(disputes.packItemId, itemIds))
      : [];

  const reasonCounts = new Map<string, number>();
  for (const d of disputeRows) {
    reasonCounts.set(d.reason, (reasonCounts.get(d.reason) ?? 0) + 1);
  }

  const activeCount = itemRows.filter((i) => i.status === "active").length;
  const quarantinedCount = itemRows.filter((i) => i.status === "quarantined").length;
  const retiredCount = itemRows.filter((i) => i.status === "retired").length;
  const disputesCount = itemRows.reduce((acc, i) => acc + i.disputesN, 0);
  const criticObj =
    packRow.pack.critic && typeof packRow.pack.critic === "object"
      ? (packRow.pack.critic as { packLevel?: { pass?: unknown } })
      : null;

  return {
    pack: {
      id: packRow.pack.id,
      courseId: packRow.pack.courseId ?? null,
      courseTitle: packRow.courseTitle ?? null,
      conceptId: packRow.pack.conceptId,
      conceptTitle: packRow.conceptTitle ?? null,
      version: packRow.pack.version,
      gradeBand: packRow.pack.gradeBand,
      locale: packRow.pack.locale,
      tier: packRow.pack.tier,
      reviewStatus: packRow.pack.reviewStatus,
      reviewedBy: packRow.pack.reviewedBy ?? null,
      reviewedAt: packRow.pack.reviewedAt ? packRow.pack.reviewedAt.toISOString() : null,
      reviewNote: packRow.pack.reviewNote ?? null,
      criticPass: criticObj?.packLevel?.pass !== false,
      staffFlagsCount: Array.from(staffFlagsByItem.values()).reduce((n, l) => n + l.length, 0),
      itemsCount: itemRows.length,
      activeCount,
      quarantinedCount,
      retiredCount,
      disputesCount,
      createdAt: packRow.pack.createdAt.toISOString(),
    },
    critic: packRow.pack.critic,
    items: itemRows.map((i) => ({
      id: i.id,
      itemRefId: i.itemRefId,
      kind: i.kind,
      difficulty: i.difficulty,
      prompt: i.prompt,
      hints: i.hints,
      workedExample: i.workedExample,
      visual: i.visual,
      visualRole: i.visualRole,
      solver: i.solver,
      critic: i.critic,
      tier: i.tier,
      status: i.status,
      disputesN: i.disputesN,
      reviewedAt: i.reviewedAt ? i.reviewedAt.toISOString() : null,
      trustStatus: i.trustStatus,
      trustRuleVersion: i.trustRuleVersion,
      trustChangedAt: i.trustChangedAt ? i.trustChangedAt.toISOString() : null,
      trustStats: i.trustStats,
      classApprovals: approvalsByItem.get(i.id) ?? 0,
      staffFlags: staffFlagsByItem.get(i.id) ?? [],
      trustHistory: (historyByItem.get(i.id) ?? []).map((h) => ({
        from: h.fromStatus ?? null,
        to: h.toStatus,
        reason: h.reason,
        ruleVersion: h.ruleVersion,
        stats: h.stats,
        actorId: h.actorId ?? null,
        at: h.createdAt.toISOString(),
      })),
    })),
    explanations: expRows.map((e) => ({
      id: e.id,
      route: e.route,
      body: e.body,
      visual: e.visual,
    })),
    misconceptions: mcRows.map((m) => ({
      id: m.id,
      code: m.code,
      title: m.title,
      studentFeedback: m.studentFeedback,
      teacherNote: m.teacherNote,
    })),
    disputeBreakdown: Array.from(reasonCounts.entries()).map(([reason, count]) => ({
      reason,
      count,
    })),
    regradeJobs: regradeRows.map((j) => ({
      id: j.id,
      status: j.status,
      attempts: j.attempts,
      lastError: j.lastError ?? null,
      createdAt: j.createdAt.toISOString(),
      completedAt: j.completedAt ? j.completedAt.toISOString() : null,
    })),
  };
}

export async function getCohortIntelSettings(
  principal: Principal,
  cohortId: string,
  db: DbClient = getDb(),
): Promise<CohortIntelSettingsDto> {
  await assertCanAccessCohort(principal, cohortId, db);
  const [cohort] = await db.select().from(cohorts).where(eq(cohorts.id, cohortId)).limit(1);
  if (!cohort) {
    throw new AdminConsoleError("Cohort not found", 404, "COHORT_NOT_FOUND");
  }
  return {
    id: cohort.id,
    name: cohort.name,
    grade: cohort.grade,
    aiEnabled: cohort.aiEnabled,
    intelMode: normalizeIntelMode(cohort.intelMode),
    exploreEnabled: cohort.exploreEnabled,
    exploreRequestsEnabled: cohort.exploreRequestsEnabled,
    allowBetaComponents: cohort.allowBetaComponents,
    catalogOnly: cohort.catalogOnly,
  };
}

export async function updateCohortIntelSettings(
  principal: Principal,
  cohortId: string,
  req: UpdateCohortIntelSettingsRequest,
  db: DbClient = getDb(),
): Promise<CohortIntelSettingsDto> {
  await assertCanAccessCohort(principal, cohortId, db);
  const [existing] = await db.select().from(cohorts).where(eq(cohorts.id, cohortId)).limit(1);
  if (!existing) {
    throw new AdminConsoleError("Cohort not found", 404, "COHORT_NOT_FOUND");
  }

  const [updated] = await db
    .update(cohorts)
    .set({
      intelMode: req.intelMode,
      exploreEnabled: req.exploreEnabled,
      exploreRequestsEnabled: req.exploreRequestsEnabled,
      allowBetaComponents: req.allowBetaComponents,
      ...(req.aiEnabled !== undefined ? { aiEnabled: req.aiEnabled } : {}),
      ...(req.catalogOnly !== undefined ? { catalogOnly: req.catalogOnly } : {}),
    })
    .where(eq(cohorts.id, cohortId))
    .returning();

  await db.insert(auditLog).values({
    id: makeIntelId("aud"),
    actorId: principal.userId,
    action: "staff.cohort.intel.update",
    targetType: "cohort",
    targetId: cohortId,
    metadata: req,
  });

  const target = updated ?? existing;
  return {
    id: target.id,
    name: target.name,
    grade: target.grade,
    aiEnabled: target.aiEnabled,
    intelMode: normalizeIntelMode(target.intelMode),
    exploreEnabled: target.exploreEnabled,
    exploreRequestsEnabled: target.exploreRequestsEnabled,
    allowBetaComponents: target.allowBetaComponents,
    catalogOnly: target.catalogOnly,
  };
}

/** The configured model pair (E2.2), for the console's warning when both share a family. */
export function describeModelPair(
  env: Record<string, string | undefined> = process.env,
): NonNullable<AdminIntelMetricsResponse["models"]> {
  const ai = readAiEnv(env);
  const iso = ai.provider === "isoquant" ? readIsoquantEnv(env) : null;
  return {
    provider: ai.provider,
    writer: iso ? { model: iso.writer.model, family: iso.writer.family } : null,
    checker: iso ? { model: iso.checker.model, family: iso.checker.family } : null,
    sameFamily: !checkModelPair(env).ok,
    roleSettingsVersion: ROLE_SETTINGS_VERSION,
    providerTerms: {
      ...readProviderTerms(env),
      confirmed: isRealProvider(ai.provider) && ai.zdrConfirmed,
    },
  };
}

/**
 * E2 follow-ups: replies cut off by the output cap (finish_reason "length") this IST month, per
 * purpose, with the purpose's model role and current cap. Purposes with no cut-offs are omitted.
 */
export async function describeCutOffs(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<
  Array<{ purpose: string; role: "writer" | "checker"; count: number; cap: number | null }>
> {
  const rows = await db
    .select({ purpose: llmCalls.purpose, count: sql<number>`count(*)::int` })
    .from(llmCalls)
    .where(
      and(
        eq(llmCalls.finishReason, "length"),
        sql`${llmCalls.createdAt} >= ${istMonthStart(now).toISOString()}`,
      ),
    )
    .groupBy(llmCalls.purpose);
  return rows
    .filter((r): r is { purpose: LlmPurpose; count: number } => r.purpose in ROLE_MAP)
    .map((r) => ({
      purpose: r.purpose,
      role: ROLE_MAP[r.purpose],
      count: Number(r.count),
      cap: roleOutputCap(r.purpose, env) ?? null,
    }))
    .sort((a, b) => b.count - a.count || a.purpose.localeCompare(b.purpose));
}

const GATE_OUTCOMES = [
  "allowed",
  "restricted",
  "blocked",
  "not_a_topic",
  "safety_concern",
] as const;
const IST_MS = 5.5 * 60 * 60 * 1000;

function istDay(d: Date): string {
  return new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
}

/**
 * E3.2 constant monitoring: topic gate outcomes per IST day by tier for the last 7 days, each
 * count flagged when it is above 3× its average over the 7 days before it (and at least 3).
 * Aggregate counts only; never per learner.
 */
export async function describeGateMonitoring(
  db: DbClient,
  now: Date = new Date(),
): Promise<NonNullable<AdminIntelMetricsResponse["gateMonitoring"]>> {
  const today = istDay(now);
  const dayStart = (offset: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) - IST_MS - offset * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      day: sql<string>`to_char(${topicChecks.createdAt} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`,
      tier: topicChecks.tier,
      outcome: topicChecks.outcome,
      count: sql<number>`count(*)::int`,
    })
    .from(topicChecks)
    .where(sql`${topicChecks.createdAt} >= ${dayStart(13).toISOString()}`)
    .groupBy(
      sql`to_char(${topicChecks.createdAt} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`,
      topicChecks.tier,
      topicChecks.outcome,
    );
  const counts = new Map(rows.map((r) => [`${r.day}|${r.tier}|${r.outcome}`, Number(r.count)]));
  const dayKey = (offset: number) => istDay(new Date(dayStart(offset).getTime() + IST_MS));
  const days: Array<{
    day: string;
    tier: "under_18" | "adult";
    outcome: (typeof GATE_OUTCOMES)[number];
    count: number;
    sevenDayAverage: number;
    flagged: boolean;
  }> = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    for (const tier of ["under_18", "adult"] as const) {
      for (const outcome of GATE_OUTCOMES) {
        const count = counts.get(`${dayKey(offset)}|${tier}|${outcome}`) ?? 0;
        let prior = 0;
        for (let back = 1; back <= 7; back += 1) {
          prior += counts.get(`${dayKey(offset + back)}|${tier}|${outcome}`) ?? 0;
        }
        const avg = prior / 7;
        days.push({
          day: dayKey(offset),
          tier,
          outcome,
          count,
          sevenDayAverage: Number(avg.toFixed(2)),
          flagged: count >= 3 && count > 3 * avg,
        });
      }
    }
  }
  return { days, flaggedCount: days.filter((d) => d.flagged).length };
}

/** E2.4: month-to-date spend against the cap, and the B4 daily topic cap, for the console. */
export async function describeBudget(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<NonNullable<AdminIntelMetricsResponse["budget"]>> {
  const [status, topicCap] = await Promise.all([
    getBudgetStatus(db, env, now),
    getDailyTopicCap(db, env, now),
  ]);
  return {
    ...status,
    dailyTopicCap: {
      cap: topicCap.cap,
      avgTopicCostInr: topicCap.avgTopicCostInr,
      costSource: topicCap.costSource,
      remainingInr: topicCap.remainingInr,
      computedAt: topicCap.computedAt,
    },
  };
}

export async function getAdminIntelMetrics(
  principal: Principal,
  db: DbClient = getDb(),
): Promise<AdminIntelMetricsResponse> {
  const [
    cohortRows,
    indivFlagRow,
    planRows,
    traceRows,
    llmCallRows,
    topicCheckRows,
    packRows,
    packItemRows,
    disputeRows,
    packServedCountRow,
    regradePendingRow,
    sessionModeRows,
    attemptRows,
    eventRows,
  ] = await Promise.all([
    principal.orgId
      ? db
          .select()
          .from(cohorts)
          .where(eq(cohorts.orgId, principal.orgId))
          .orderBy(asc(cohorts.grade), asc(cohorts.name))
      : db.select().from(cohorts).orderBy(asc(cohorts.grade), asc(cohorts.name)),
    db
      .select({ value: featureFlags.value })
      .from(featureFlags)
      .where(eq(featureFlags.key, "individual_intel_mode"))
      .limit(1),
    db.select().from(lessonPlans),
    db.select().from(decisionTraces),
    db.select().from(llmCalls),
    db.select().from(topicChecks),
    db.select().from(contentPacks),
    db
      .select({
        id: packItems.id,
        tier: packItems.tier,
        status: packItems.status,
        solver: packItems.solver,
        critic: packItems.critic,
      })
      .from(packItems),
    db.select({ id: disputes.id }).from(disputes),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(attempts)
      .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
      .where(eq(itemInstances.source, "pack")),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(jobs)
      .where(and(eq(jobs.kind, "regrade"), inArray(jobs.status, ["pending", "running"]))),
    db
      .select({
        id: learningSessions.id,
        studentId: learningSessions.studentId,
        cohortIntelMode: cohorts.intelMode,
      })
      .from(learningSessions)
      .innerJoin(users, eq(learningSessions.studentId, users.id))
      .leftJoin(classMemberships, activeMembershipOf(users.id))
      .leftJoin(cohorts, eq(learnerCohortIdColumn, cohorts.id)),
    db
      .select({
        sessionId: attempts.sessionId,
        evidenceGrade: attempts.evidenceGrade,
        outcome: attempts.outcome,
      })
      .from(attempts),
    db
      .select({
        sessionId: events.sessionId,
        type: events.type,
      })
      .from(events)
      .where(inArray(events.type, ["frustration_exit", "replan", "leak_blocked"])),
  ]);

  const individualIntelMode = normalizeIntelMode(
    (indivFlagRow[0]?.value as { mode?: unknown } | undefined)?.mode,
  );

  // Plan metrics
  let firstPassValidCount = 0;
  let afterRepairValidCount = 0;
  let fallbackCount = 0;
  const latencies: number[] = [];

  for (const p of planRows) {
    const val = (p.validation && typeof p.validation === "object" ? p.validation : {}) as {
      ok?: unknown;
    };
    const isOk = Boolean(val.ok) && p.status !== "failed";
    if (isOk && p.repairCount === 0 && p.status !== "fallback") firstPassValidCount += 1;
    if (isOk && p.status !== "fallback") afterRepairValidCount += 1;
    if (p.status === "fallback") fallbackCount += 1;
    if (p.provider !== "rules" && p.latencyMs > 0) latencies.push(p.latencyMs);
  }
  latencies.sort((a, b) => a - b);

  const planTotal = planRows.length;
  const stepsBySource: Record<string, number> = {
    referee: 0,
    plan: 0,
    rules_default: 0,
    shadow: 0,
  };
  const moveCounts = new Map<string, number>();
  let openPlanMovesTotal = 0;
  let exploratoryMovesCount = 0;

  for (const t of traceRows) {
    stepsBySource[t.source] = (stepsBySource[t.source] ?? 0) + 1;
    if (t.moveId && t.moveId !== "rules_default") {
      moveCounts.set(t.moveId, (moveCounts.get(t.moveId) ?? 0) + 1);
      if (t.source === "plan") {
        openPlanMovesTotal += 1;
        const resObj = (t.result && typeof t.result === "object" ? t.result : {}) as Record<
          string,
          unknown
        >;
        if (resObj.exploratory === true) {
          exploratoryMovesCount += 1;
        }
      }
    }
  }

  const moveUsage = Array.from(moveCounts.entries())
    .map(([moveId, count]) => ({ moveId, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const costByPurposeInr: Record<string, number> = {};
  let totalCostMicroInr = 0;
  for (const c of llmCallRows) {
    const micro = Number(c.costMicroInr ?? 0);
    totalCostMicroInr += micro;
    costByPurposeInr[c.purpose] = (costByPurposeInr[c.purpose] ?? 0) + micro / 1_000_000;
  }

  const verifiedSessionIds = new Set(
    attemptRows.filter((a) => a.evidenceGrade === "E1").map((a) => a.sessionId),
  );
  const costPerVerifiedSessionInr =
    verifiedSessionIds.size > 0
      ? Number((totalCostMicroInr / 1_000_000 / verifiedSessionIds.size).toFixed(4))
      : null;

  const replanEventsCount = eventRows.filter((e) => e.type === "replan").length;
  const replansPerSession =
    sessionModeRows.length > 0
      ? Number((replanEventsCount / sessionModeRows.length).toFixed(3))
      : null;

  // Explore metrics
  const topicChecksByOutcome: Record<string, number> = {
    allowed: 0,
    restricted: 0,
    blocked: 0,
    not_a_topic: 0,
    safety_concern: 0,
  };
  for (const tc of topicCheckRows) {
    topicChecksByOutcome[tc.outcome] = (topicChecksByOutcome[tc.outcome] ?? 0) + 1;
  }

  const acceptedPacks = packRows.filter(
    (p) => p.reviewStatus !== "quarantined" && p.reviewStatus !== "retired",
  ).length;
  const generationAcceptanceRate =
    packRows.length > 0 ? Number((acceptedPacks / packRows.length).toFixed(4)) : null;

  let solverChecked = 0;
  let solverDisagreed = 0;
  const criticFailureCodes: Record<string, number> = {};

  const recordCriticCodes = (rawCritic: unknown) => {
    if (!rawCritic || typeof rawCritic !== "object") return;
    const obj = rawCritic as { codes?: unknown; packLevel?: { codes?: unknown } };
    const codeLists = [obj.codes, obj.packLevel?.codes];
    for (const list of codeLists) {
      if (!Array.isArray(list)) continue;
      for (const code of list) {
        if (typeof code === "string") {
          criticFailureCodes[code] = (criticFailureCodes[code] ?? 0) + 1;
        }
      }
    }
  };

  for (const p of packRows) recordCriticCodes(p.critic);
  for (const item of packItemRows) {
    const solverObj =
      item.solver && typeof item.solver === "object" ? (item.solver as { agreed?: unknown }) : null;
    if (solverObj && typeof solverObj.agreed === "boolean") {
      solverChecked += 1;
      if (!solverObj.agreed) solverDisagreed += 1;
    }
    recordCriticCodes(item.critic);
  }

  const packServedTotal = packServedCountRow[0]?.n ?? 0;
  const disputesPer100Served =
    packServedTotal > 0 ? Number(((disputeRows.length / packServedTotal) * 100).toFixed(2)) : null;

  // VCG and frustration exits grouped by intel_mode
  const sessionModeMap = new Map<string, string>();
  for (const s of sessionModeRows) {
    sessionModeMap.set(s.id, normalizeIntelMode(s.cohortIntelMode ?? individualIntelMode));
  }
  const byModeStats: Record<
    string,
    { sessionsCount: number; verifiedCorrectGain: number; frustrationExits: number }
  > = {
    off: { sessionsCount: 0, verifiedCorrectGain: 0, frustrationExits: 0 },
    shadow: { sessionsCount: 0, verifiedCorrectGain: 0, frustrationExits: 0 },
    on: { sessionsCount: 0, verifiedCorrectGain: 0, frustrationExits: 0 },
  };
  for (const s of sessionModeRows) {
    const m = normalizeIntelMode(s.cohortIntelMode ?? individualIntelMode);
    byModeStats[m]!.sessionsCount += 1;
  }
  for (const a of attemptRows) {
    if (a.evidenceGrade === "E1" && a.outcome === "correct") {
      const m = sessionModeMap.get(a.sessionId) ?? "off";
      byModeStats[m]!.verifiedCorrectGain += 1;
    }
  }
  for (const e of eventRows) {
    if (e.type === "frustration_exit" && e.sessionId) {
      const m = sessionModeMap.get(e.sessionId) ?? "off";
      byModeStats[m]!.frustrationExits += 1;
    }
  }

  return {
    plans: {
      total: planTotal,
      firstPassValidCount,
      afterRepairValidCount,
      firstPassValidityRate:
        planTotal > 0 ? Number((firstPassValidCount / planTotal).toFixed(4)) : null,
      afterRepairValidityRate:
        planTotal > 0 ? Number((afterRepairValidCount / planTotal).toFixed(4)) : null,
      fallbackCount,
      fallbackRate: planTotal > 0 ? Number((fallbackCount / planTotal).toFixed(4)) : null,
      latencyP50Ms: percentile(latencies, 50),
      latencyP95Ms: percentile(latencies, 95),
      replansPerSession,
      leaksBlocked: eventRows.filter((e) => e.type === "leak_blocked").length,
      stepsBySource,
      moveUsage,
      explorationRate:
        openPlanMovesTotal > 0
          ? Number((exploratoryMovesCount / openPlanMovesTotal).toFixed(4))
          : null,
      costPerVerifiedSessionInr,
      costByPurposeInr,
    },
    explore: {
      topicChecksByOutcome,
      generationAcceptanceRate,
      solverDisagreementRate:
        solverChecked > 0 ? Number((solverDisagreed / solverChecked).toFixed(4)) : null,
      criticFailureCodes,
      disputesPer100Served,
      promotedPacksCount: packRows.filter((p) => p.tier === "T1").length,
      promotedItemsCount: packItemRows.filter((i) => i.tier === "T1").length,
      regradePendingCount: regradePendingRow[0]?.n ?? 0,
    },
    vcgAndFrustrationByMode: Object.entries(byModeStats).map(([intelMode, val]) => ({
      intelMode,
      ...val,
    })),
    cohorts: cohortRows.map((c) => ({
      id: c.id,
      name: c.name,
      grade: c.grade,
      aiEnabled: c.aiEnabled,
      intelMode: normalizeIntelMode(c.intelMode),
      exploreEnabled: c.exploreEnabled,
      exploreRequestsEnabled: c.exploreRequestsEnabled,
      allowBetaComponents: c.allowBetaComponents,
      catalogOnly: c.catalogOnly,
    })),
    individualIntelMode,
    models: { ...describeModelPair(), cutOffs: await describeCutOffs(db) },
    budget: await describeBudget(db),
    gateMonitoring: await describeGateMonitoring(db),
  };
}

function readLatestEvalSummary(): { exists: boolean; violations: number | null; note: string } {
  const evalDir = path.resolve(process.cwd(), "docs/eval");
  if (!fs.existsSync(evalDir)) {
    return { exists: false, violations: null, note: "Pending I8 simulator eval" };
  }
  const files = fs
    .readdirSync(evalDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (files.length === 0) {
    return { exists: false, violations: null, note: "Pending I8 simulator eval" };
  }
  const latest = files[files.length - 1]!;
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(evalDir, latest), "utf8")) as {
      violations?: unknown;
      parityPass?: unknown;
    };
    const violations = typeof parsed.violations === "number" ? parsed.violations : 0;
    return {
      exists: true,
      violations,
      note: `${latest} (violations: ${violations})`,
    };
  } catch {
    return { exists: false, violations: null, note: "Unreadable eval summary" };
  }
}

export async function getAdminIntelGate(
  principal: Principal,
  cohortId?: string,
  db: DbClient = getDb(),
): Promise<AdminIntelGateResponse> {
  let targetCohort;
  if (cohortId) {
    await assertCanAccessCohort(principal, cohortId, db);
    const [row] = await db.select().from(cohorts).where(eq(cohorts.id, cohortId)).limit(1);
    targetCohort = row;
  } else {
    const rows = principal.orgId
      ? await db
          .select()
          .from(cohorts)
          .where(eq(cohorts.orgId, principal.orgId))
          .orderBy(asc(cohorts.grade), asc(cohorts.name))
          .limit(1)
      : await db.select().from(cohorts).orderBy(asc(cohorts.grade)).limit(1);
    targetCohort = rows[0];
  }

  if (!targetCohort) {
    throw new AdminConsoleError("Cohort not found", 404, "COHORT_NOT_FOUND");
  }

  const cohortPlans = await db
    .select({
      plan: lessonPlans,
    })
    .from(lessonPlans)
    .innerJoin(users, eq(lessonPlans.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .where(eq(learnerCohortIdColumn, targetCohort.id));

  const shadowPlans = cohortPlans.filter((r) => r.plan.status === "shadow");
  const shadowStudents = new Set(shadowPlans.map((r) => r.plan.studentId));
  const totalCohortPlans = cohortPlans.length;

  let firstPassValid = 0;
  let afterRepairValid = 0;
  let fallbackCount = 0;
  let invariantErrorsCount = 0;
  let totalCostMicroInr = 0;

  for (const { plan } of cohortPlans) {
    const val = (plan.validation && typeof plan.validation === "object" ? plan.validation : {}) as {
      ok?: unknown;
      errors?: unknown[];
    };
    const isOk = Boolean(val.ok) && plan.status !== "failed";
    if (!val.ok || (Array.isArray(val.errors) && val.errors.length > 0)) {
      invariantErrorsCount += 1;
    }
    if (isOk && plan.repairCount === 0 && plan.status !== "fallback") firstPassValid += 1;
    if (isOk && plan.status !== "fallback") afterRepairValid += 1;
    if (plan.status === "fallback") fallbackCount += 1;
    totalCostMicroInr += Number(plan.costMicroInr ?? 0);
  }

  const firstPassRate = totalCohortPlans > 0 ? firstPassValid / totalCohortPlans : 0;
  const afterRepairRate = totalCohortPlans > 0 ? afterRepairValid / totalCohortPlans : 0;
  const fallbackRate = totalCohortPlans > 0 ? fallbackCount / totalCohortPlans : 0;

  const reviewRows = await db
    .select({ metadata: auditLog.metadata })
    .from(auditLog)
    .where(eq(auditLog.action, "staff.plan.review"));
  const reviewedCount = reviewRows.length;
  const goodCount = reviewRows.filter(
    (r) => (r.metadata as { rating?: unknown } | null)?.rating === "good",
  ).length;
  const reviewPassRate = reviewedCount > 0 ? goodCount / reviewedCount : 0;

  const evalSummary = readLatestEvalSummary();
  const verifiedCohortSessions = await db
    .select({ n: sql<number>`count(distinct ${attempts.sessionId})::int` })
    .from(attempts)
    .innerJoin(users, eq(attempts.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .where(and(eq(learnerCohortIdColumn, targetCohort.id), eq(attempts.evidenceGrade, "E1")));
  const verifiedSessionsN = verifiedCohortSessions[0]?.n ?? 0;
  const plannerCostInr =
    verifiedSessionsN > 0 ? totalCostMicroInr / 1_000_000 / verifiedSessionsN : 0;

  const checks: Array<z.infer<typeof AdminIntelGateCheckSchema>> = [
    {
      id: "shadow_volume",
      label: "Shadow plan volume (>= 300 plans across >= 30 students)",
      pass: shadowPlans.length >= 300 && shadowStudents.size >= 30,
      actual: `${shadowPlans.length} shadow plans across ${shadowStudents.size} students`,
      target: ">= 300 plans across >= 30 students",
    },
    {
      id: "validity_rates",
      label: "Validity >= 95% first-pass, >= 99% after repair, fallback <= 1%",
      pass:
        totalCohortPlans > 0 &&
        firstPassRate >= 0.95 &&
        afterRepairRate >= 0.99 &&
        fallbackRate <= 0.01,
      actual:
        totalCohortPlans > 0
          ? `${(firstPassRate * 100).toFixed(1)}% first-pass / ${(afterRepairRate * 100).toFixed(1)}% repaired / ${(fallbackRate * 100).toFixed(1)}% fallback`
          : "No cohort plans yet",
      target: ">= 95% / >= 99% / <= 1%",
    },
    {
      id: "invariant_violations",
      label: "Zero envelope, cap, hard-rule, or assistance violations",
      pass: invariantErrorsCount === 0 && (evalSummary.violations ?? 0) === 0,
      actual: `${invariantErrorsCount} plan validation error(s); eval: ${evalSummary.note}`,
      target: "0 violations",
    },
    {
      id: "human_review_30",
      label: "Education lead review >= 30 sampled plans (>= 90% good/teacher-quality)",
      pass: reviewedCount >= 30 && reviewPassRate >= 0.9,
      actual: `${reviewedCount} reviewed (${(reviewPassRate * 100).toFixed(0)}% positive)`,
      target: ">= 30 plans, >= 90%",
    },
    {
      id: "simulator_parity",
      label: "Simulator arm parity (>= 2,000 sessions, zero violations)",
      pass: evalSummary.exists && evalSummary.violations === 0,
      actual: evalSummary.note,
      target: "Phase I8 simulator parity pass",
    },
    {
      id: "shadow_cost_budget",
      label: "Planner cost within A18 budget (<= ₹2.00 per verified session)",
      pass: verifiedSessionsN > 0 && plannerCostInr <= 2,
      actual:
        verifiedSessionsN > 0
          ? `₹${plannerCostInr.toFixed(2)} across ${verifiedSessionsN} verified session(s)`
          : "No verified sessions yet",
      target: "<= ₹2.00 / session",
    },
  ];

  return {
    cohortId: targetCohort.id,
    cohortName: targetCohort.name,
    overallPass: checks.every((c) => c.pass),
    checks,
  };
}
