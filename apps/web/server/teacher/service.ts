import type {
  PracticeStatus,
  ResolveFlagRequest,
  TeacherCohortOverviewResponse,
  TeacherCohortsResponse,
  TeacherFlagDto,
  TeacherFlagsResponse,
  TeacherStudentDetailResponse,
} from "@gaps/contracts";
import {
  and,
  asc,
  attempts,
  chapters,
  classMemberships,
  cohorts,
  conceptBeliefs,
  concepts,
  courses,
  createTeacherRepo,
  decisionTraces,
  desc,
  eq,
  flags,
  getDb,
  inArray,
  isNull,
  itemInstances,
  learningSessions,
  lessonPlans,
  packItems,
  classItemApprovals,
  practiceStatus,
  studentState,
  users,
  worlds,
  type DbClient,
} from "@gaps/db";
import { isTrustStatus, trustSourceFor, type TrustSource } from "@gaps/intelligence";
import { assertCanAccessCohort } from "@/server/auth/guard";
import { activeMembershipOf, learnerCohortIdColumn } from "@/server/classes/school";
import { filterTeacherVisibleFlags, loadTeacherScope } from "@/server/classes/teacher-scope";
import type { Principal } from "@/server/auth/session";

export class TeacherServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "TEACHER_SERVICE_ERROR") {
    super(message);
    this.name = "TeacherServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function normalizeIntelMode(raw: string): "off" | "shadow" | "on" {
  return raw === "on" || raw === "shadow" ? raw : "off";
}

function extractPromptPreview(prompt: unknown): string {
  if (typeof prompt === "string") return prompt.slice(0, 120);
  if (prompt && typeof prompt === "object") {
    const obj = prompt as Record<string, unknown>;
    if (typeof obj.stem === "string") return obj.stem.slice(0, 120);
    if (typeof obj.text === "string") return obj.text.slice(0, 120);
    if (Array.isArray(obj.segments)) {
      const text = obj.segments
        .map((s) =>
          s && typeof s === "object" && typeof (s as { text?: unknown }).text === "string"
            ? (s as { text: string }).text
            : "",
        )
        .join(" ")
        .trim();
      if (text) return text.slice(0, 120);
    }
  }
  return "Item flagged for review";
}

export async function listTeacherCohorts(
  principal: Principal,
  db: DbClient = getDb(),
): Promise<TeacherCohortsResponse> {
  const cohortRows =
    principal.role === "teacher"
      ? await createTeacherRepo(principal.userId, db).getAssignedCohorts()
      : principal.orgId
        ? await db.select().from(cohorts).where(eq(cohorts.orgId, principal.orgId))
        : [];

  if (cohortRows.length === 0) {
    return { cohorts: [] };
  }

  const cohortIds = cohortRows.map((c) => c.id);
  const [studentRows, allOpenFlagRows] = await Promise.all([
    db
      .select({ id: users.id, cohortId: learnerCohortIdColumn })
      .from(users)
      .leftJoin(classMemberships, activeMembershipOf(users.id))
      .where(
        and(
          inArray(learnerCohortIdColumn, cohortIds),
          eq(users.role, "student"),
          isNull(users.deletedAt),
        ),
      ),
    db
      .select({
        id: flags.id,
        cohortId: flags.cohortId,
        studentId: flags.studentId,
        kind: flags.kind,
        sourceType: flags.sourceType,
        sourceId: flags.sourceId,
      })
      .from(flags)
      .where(and(inArray(flags.cohortId, cohortIds), eq(flags.status, "open"))),
  ]);
  const flagScope = await loadTeacherScope(
    Array.from(new Set(allOpenFlagRows.map((f) => f.studentId).filter((v): v is string => !!v))),
    db,
  );
  const openFlagRows = await filterTeacherVisibleFlags(allOpenFlagRows, flagScope, db);

  const studentsByCohort = new Map<string, number>();
  for (const s of studentRows) {
    if (!s.cohortId) continue;
    studentsByCohort.set(s.cohortId, (studentsByCohort.get(s.cohortId) ?? 0) + 1);
  }

  const openFlagsByCohort = new Map<string, number>();
  for (const f of openFlagRows) {
    if (!f.cohortId) continue;
    openFlagsByCohort.set(f.cohortId, (openFlagsByCohort.get(f.cohortId) ?? 0) + 1);
  }

  return {
    cohorts: cohortRows
      .slice()
      .sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name))
      .map((c) => ({
        id: c.id,
        name: c.name,
        grade: c.grade,
        aiEnabled: c.aiEnabled,
        intelMode: normalizeIntelMode(c.intelMode),
        exploreEnabled: c.exploreEnabled,
        studentCount: studentsByCohort.get(c.id) ?? 0,
        openFlagsCount: openFlagsByCohort.get(c.id) ?? 0,
      })),
  };
}

/** The "New" chip: learners whose membership started in the last 7 days. */
const NEW_MEMBER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export async function getTeacherCohortOverview(
  principal: Principal,
  cohortId: string,
  db: DbClient = getDb(),
): Promise<TeacherCohortOverviewResponse> {
  await assertCanAccessCohort(principal, cohortId, db);

  const [cohort] = await db.select().from(cohorts).where(eq(cohorts.id, cohortId)).limit(1);
  if (!cohort) {
    throw new TeacherServiceError("Class not found", 404, "COHORT_NOT_FOUND");
  }

  const studentRows = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      status: users.status,
      sparksTotal: studentState.sparksTotal,
    })
    .from(users)
    .leftJoin(studentState, eq(studentState.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .where(
      and(eq(learnerCohortIdColumn, cohortId), eq(users.role, "student"), isNull(users.deletedAt)),
    )
    .orderBy(asc(users.displayName));

  const studentIds = studentRows.map((s) => s.id);
  // Class join amendment: the teacher sees school-subject concepts and worlds only.
  const scope = await loadTeacherScope(studentIds, db);

  const schoolConceptRows = await db
    .select({
      id: concepts.id,
      title: concepts.title,
      studentTitle: concepts.studentTitle,
      unitId: chapters.id,
      unitTitle: chapters.title,
      unitOrd: chapters.ord,
      topoOrder: concepts.topoOrder,
      source: concepts.source,
    })
    .from(concepts)
    .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
    .innerJoin(courses, eq(chapters.courseId, courses.id))
    .where(
      scope.schoolCourseIds.size > 0
        ? inArray(courses.id, Array.from(scope.schoolCourseIds))
        : eq(courses.id, "__none__"),
    )
    .orderBy(asc(courses.id), asc(chapters.ord), asc(concepts.topoOrder), asc(concepts.id));

  // Class join: when each learner's current membership started, and how they joined.
  const membershipRows =
    studentIds.length > 0
      ? await db
          .select({
            studentId: classMemberships.studentId,
            source: classMemberships.source,
            joinedAt: classMemberships.joinedAt,
          })
          .from(classMemberships)
          .where(
            and(
              eq(classMemberships.cohortId, cohortId),
              isNull(classMemberships.endedAt),
              inArray(classMemberships.studentId, studentIds),
            ),
          )
      : [];
  const membershipByStudent = new Map(membershipRows.map((m) => [m.studentId, m]));
  const newSince = Date.now() - NEW_MEMBER_WINDOW_MS;

  const [beliefRows, practiceRows, allOpenFlagRows, allSessionRows] =
    studentIds.length > 0
      ? await Promise.all([
          db.select().from(conceptBeliefs).where(inArray(conceptBeliefs.studentId, studentIds)),
          db.select().from(practiceStatus).where(inArray(practiceStatus.studentId, studentIds)),
          db
            .select({
              id: flags.id,
              studentId: flags.studentId,
              kind: flags.kind,
              sourceType: flags.sourceType,
              sourceId: flags.sourceId,
            })
            .from(flags)
            .where(and(eq(flags.cohortId, cohortId), eq(flags.status, "open"))),
          db
            .select({
              studentId: learningSessions.studentId,
              startedAt: learningSessions.startedAt,
              worldId: learningSessions.worldId,
              focusConceptId: learningSessions.focusConceptId,
            })
            .from(learningSessions)
            .where(inArray(learningSessions.studentId, studentIds))
            .orderBy(desc(learningSessions.startedAt)),
        ])
      : [[], [], [], []];
  const openFlagRows = await filterTeacherVisibleFlags(allOpenFlagRows, scope, db);
  const sessionRows = allSessionRows.filter((row) => scope.isVisibleSession(row));

  const beliefMap = new Map<string, (typeof beliefRows)[number]>();
  for (const b of beliefRows) {
    beliefMap.set(`${b.studentId}:${b.conceptId}`, b);
  }
  const practiceMap = new Map<string, PracticeStatus>();
  for (const p of practiceRows) {
    practiceMap.set(`${p.studentId}:${p.conceptId}`, p.status as PracticeStatus);
  }

  const openFlagsByStudent = new Map<string, number>();
  for (const f of openFlagRows) {
    if (!f.studentId) continue;
    openFlagsByStudent.set(f.studentId, (openFlagsByStudent.get(f.studentId) ?? 0) + 1);
  }

  const lastActiveByStudent = new Map<string, string>();
  for (const s of sessionRows) {
    if (!lastActiveByStudent.has(s.studentId)) {
      lastActiveByStudent.set(s.studentId, s.startedAt.toISOString());
    }
  }

  const conceptList = schoolConceptRows.map((c) => ({
    id: c.id,
    title: c.title,
    studentTitle: c.studentTitle,
    unitId: c.unitId,
    unitTitle: c.unitTitle,
    source: (c.source === "generated" ? "generated" : "curated") as "curated" | "generated",
  }));

  const students = studentRows.map((s) => {
    const membership = membershipByStudent.get(s.id);
    const selfJoined = membership !== undefined && membership.source !== "provisioned";
    const cells: TeacherCohortOverviewResponse["students"][number]["cells"] = {};
    let demonstratedCount = 0;
    let needsSupportCount = 0;

    for (const c of conceptList) {
      const key = `${s.id}:${c.id}`;
      const b = beliefMap.get(key);
      const status = (b?.status ?? "not_assessed") as
        "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";
      if (status === "demonstrated" || status === "retained") demonstratedCount += 1;
      if (status === "needs_support") needsSupportCount += 1;

      cells[c.id] = {
        conceptId: c.id,
        status,
        reliability: (b?.reliability ?? "missing") as
          "missing" | "stale" | "conflicting" | "supported",
        independentN: b?.independentN ?? 0,
        activeMisconceptionsN: b?.activeMisconceptionIds.length ?? 0,
        practiceStatus: practiceMap.get(key) ?? "unexplored",
      };
    }

    return {
      id: s.id,
      displayName: s.displayName,
      username: s.username ?? "",
      status: s.status,
      sparksTotal: s.sparksTotal ?? 0,
      demonstratedCount,
      needsSupportCount,
      openFlagsCount: openFlagsByStudent.get(s.id) ?? 0,
      lastActiveAt: lastActiveByStudent.get(s.id) ?? null,
      cells,
      joinedAt: membership?.joinedAt.toISOString() ?? null,
      isNew: membership !== undefined && membership.joinedAt.getTime() >= newSince,
      selfJoined,
      canRemove: principal.role === "staff_admin" || selfJoined,
    };
  });

  return {
    cohort: {
      id: cohort.id,
      name: cohort.name,
      grade: cohort.grade,
      aiEnabled: cohort.aiEnabled,
      intelMode: normalizeIntelMode(cohort.intelMode),
      exploreEnabled: cohort.exploreEnabled,
      studentCount: studentRows.length,
      openFlagsCount: openFlagRows.length,
    },
    concepts: conceptList,
    students,
  };
}

export async function getTeacherStudentDetail(
  principal: Principal,
  cohortId: string,
  studentId: string,
  db: DbClient = getDb(),
): Promise<TeacherStudentDetailResponse> {
  await assertCanAccessCohort(principal, cohortId, db);

  const [cohort] = await db.select().from(cohorts).where(eq(cohorts.id, cohortId)).limit(1);
  if (!cohort) {
    throw new TeacherServiceError("Class not found", 404, "COHORT_NOT_FOUND");
  }

  const [student] = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      status: users.status,
      sparksTotal: studentState.sparksTotal,
    })
    .from(users)
    .leftJoin(studentState, eq(studentState.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .where(
      and(
        eq(users.id, studentId),
        eq(learnerCohortIdColumn, cohortId),
        eq(users.role, "student"),
        isNull(users.deletedAt),
      ),
    )
    .limit(1);

  if (!student) {
    throw new TeacherServiceError("Student not found in this class", 404, "STUDENT_NOT_FOUND");
  }

  const scope = await loadTeacherScope([studentId], db);
  const [allBeliefRows, allPracticeRows, allSessionRows, allOpenFlags] = await Promise.all([
    db
      .select({
        conceptId: conceptBeliefs.conceptId,
        title: concepts.title,
        status: conceptBeliefs.status,
        reliability: conceptBeliefs.reliability,
        independentN: conceptBeliefs.independentN,
        independentCorrectN: conceptBeliefs.independentCorrectN,
        activeMisconceptionIds: conceptBeliefs.activeMisconceptionIds,
      })
      .from(conceptBeliefs)
      .innerJoin(concepts, eq(conceptBeliefs.conceptId, concepts.id))
      .where(eq(conceptBeliefs.studentId, studentId))
      .orderBy(asc(concepts.topoOrder)),
    db
      .select({
        conceptId: practiceStatus.conceptId,
        title: concepts.title,
        status: practiceStatus.status,
      })
      .from(practiceStatus)
      .innerJoin(concepts, eq(practiceStatus.conceptId, concepts.id))
      .where(eq(practiceStatus.studentId, studentId)),
    db
      .select({
        id: learningSessions.id,
        mode: learningSessions.mode,
        worldId: learningSessions.worldId,
        worldTitle: courses.studentTitle,
        focusConceptId: learningSessions.focusConceptId,
        focusConceptTitle: concepts.title,
        planId: learningSessions.planId,
        planJson: learningSessions.plan,
        moveUses: learningSessions.moveUses,
        counters: learningSessions.counters,
        status: learningSessions.status,
        startedAt: learningSessions.startedAt,
        endedAt: learningSessions.endedAt,
        storedPlanJson: lessonPlans.plan,
        storedPlanProvider: lessonPlans.provider,
      })
      .from(learningSessions)
      .leftJoin(worlds, eq(learningSessions.worldId, worlds.id))
      .leftJoin(courses, eq(worlds.courseId, courses.id))
      .leftJoin(concepts, eq(learningSessions.focusConceptId, concepts.id))
      .leftJoin(lessonPlans, eq(learningSessions.planId, lessonPlans.id))
      .where(eq(learningSessions.studentId, studentId))
      .orderBy(desc(learningSessions.startedAt)),
    db
      .select({
        id: flags.id,
        kind: flags.kind,
        summary: flags.summary,
        sourceType: flags.sourceType,
        sourceId: flags.sourceId,
        createdAt: flags.createdAt,
      })
      .from(flags)
      .where(
        and(eq(flags.studentId, studentId), eq(flags.cohortId, cohortId), eq(flags.status, "open")),
      )
      .orderBy(desc(flags.createdAt)),
  ]);

  // Class join amendment: school-subject concepts, worlds and sessions only.
  const beliefRows = allBeliefRows.filter((b) => scope.isSchoolConcept(b.conceptId));
  const practiceRows = allPracticeRows.filter((p) => scope.isSchoolConcept(p.conceptId));
  const sessionRows = allSessionRows.filter((row) => scope.isVisibleSession(row)).slice(0, 30);
  const openFlags = await filterTeacherVisibleFlags(allOpenFlags, scope, db);

  const sessionIds = sessionRows.map((s) => s.id);
  const [allAttemptRows, traceRows] =
    sessionIds.length > 0
      ? await Promise.all([
          db
            .select({
              sessionId: attempts.sessionId,
              outcome: attempts.outcome,
              worldId: attempts.worldId,
              conceptId: attempts.conceptId,
              evidenceGrade: attempts.evidenceGrade,
              packItemId: itemInstances.packItemId,
              trustStatus: packItems.trustStatus,
            })
            .from(attempts)
            .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
            .leftJoin(packItems, eq(itemInstances.packItemId, packItems.id))
            .where(inArray(attempts.sessionId, sessionIds)),
          db
            .select({
              sessionId: decisionTraces.sessionId,
              source: decisionTraces.source,
              moveId: decisionTraces.moveId,
              result: decisionTraces.result,
            })
            .from(decisionTraces)
            .where(inArray(decisionTraces.sessionId, sessionIds))
            .orderBy(asc(decisionTraces.createdAt)),
        ])
      : [[], []];

  const attemptRows = allAttemptRows.filter((a) => scope.isVisibleAttempt(a));
  const attemptCountsBySession = new Map<string, { total: number; correct: number }>();
  for (const a of attemptRows) {
    const entry = attemptCountsBySession.get(a.sessionId) ?? { total: 0, correct: 0 };
    entry.total += 1;
    if (a.outcome === "correct") entry.correct += 1;
    attemptCountsBySession.set(a.sessionId, entry);
  }

  // E1.5: where each session's E1 evidence on AI-made items got its trust (teacher timeline).
  const aiPackItemIds = Array.from(
    new Set(attemptRows.map((a) => a.packItemId).filter((v): v is string => !!v)),
  );
  const approvalRowsForClass =
    aiPackItemIds.length > 0
      ? await db
          .select({
            packItemId: classItemApprovals.packItemId,
            approvedBy: classItemApprovals.approvedBy,
          })
          .from(classItemApprovals)
          .where(
            and(
              eq(classItemApprovals.cohortId, cohort.id),
              inArray(classItemApprovals.packItemId, aiPackItemIds),
            ),
          )
      : [];
  const approverByItem = new Map(approvalRowsForClass.map((r) => [r.packItemId, r.approvedBy]));
  type TimelineTrustSource = TrustSource | "class_approved_by_you";
  const trustSourcesBySession = new Map<string, Set<TimelineTrustSource>>();
  for (const a of attemptRows) {
    if (a.evidenceGrade !== "E1" || !a.packItemId || !a.trustStatus) continue;
    const source = trustSourceFor({
      trustStatus: isTrustStatus(a.trustStatus) ? a.trustStatus : "practice",
      classApproved: approverByItem.has(a.packItemId),
    });
    if (!source) continue;
    const set = trustSourcesBySession.get(a.sessionId) ?? new Set<TimelineTrustSource>();
    // "You" in the approving teacher's own view; "Class teacher" for anyone else.
    set.add(
      source === "class_approved" && approverByItem.get(a.packItemId) === principal.userId
        ? "class_approved_by_you"
        : source,
    );
    trustSourcesBySession.set(a.sessionId, set);
  }

  const movesBySession = new Map<string, Set<string>>();
  const sourceBySession = new Map<string, string>();
  for (const t of traceRows) {
    if (!movesBySession.has(t.sessionId)) {
      movesBySession.set(t.sessionId, new Set());
    }
    const set = movesBySession.get(t.sessionId)!;
    if (t.moveId && t.moveId !== "rules_default") {
      set.add(t.moveId);
    }
    const resObj = (t.result && typeof t.result === "object" ? t.result : null) as Record<
      string,
      unknown
    > | null;
    if (resObj && typeof resObj.moveFamily === "string" && resObj.moveFamily.length > 0) {
      set.add(resObj.moveFamily);
    } else if (resObj && typeof resObj.action === "string" && resObj.action.length > 0) {
      set.add(resObj.action);
    }
    if (!sourceBySession.has(t.sessionId) || t.source === "plan") {
      sourceBySession.set(t.sessionId, t.source);
    }
  }

  const sessions = sessionRows.map((s) => {
    const countersObj = (s.counters && typeof s.counters === "object" ? s.counters : {}) as Record<
      string,
      unknown
    >;
    const counterPlanObj =
      countersObj.intelPlan && typeof countersObj.intelPlan === "object"
        ? (countersObj.intelPlan as Record<string, unknown>)
        : null;
    const storedPlanObj =
      s.storedPlanJson && typeof s.storedPlanJson === "object"
        ? (s.storedPlanJson as Record<string, unknown>)
        : null;
    const sessionPlanObj =
      s.planJson && typeof s.planJson === "object" ? (s.planJson as Record<string, unknown>) : null;

    const intent =
      (typeof storedPlanObj?.intent === "string" && storedPlanObj.intent) ||
      (typeof counterPlanObj?.intent === "string" && counterPlanObj.intent) ||
      (typeof sessionPlanObj?.intent === "string" && sessionPlanObj.intent) ||
      null;

    const moveSet = new Set(movesBySession.get(s.id) ?? []);
    if (s.moveUses && typeof s.moveUses === "object") {
      for (const [k, v] of Object.entries(s.moveUses as Record<string, unknown>)) {
        if (typeof v === "number" && v > 0) {
          moveSet.add(k);
        }
      }
    }

    const planSource =
      (typeof countersObj.intelPlanSource === "string" && countersObj.intelPlanSource) ||
      (s.storedPlanProvider === "rules"
        ? "rules"
        : s.storedPlanProvider
          ? "plan"
          : sourceBySession.get(s.id)) ||
      "rules";

    const counts = attemptCountsBySession.get(s.id) ?? { total: 0, correct: 0 };

    return {
      id: s.id,
      mode: s.mode,
      worldId: s.worldId ?? null,
      worldTitle: s.worldTitle ?? null,
      focusConceptId: s.focusConceptId ?? null,
      focusConceptTitle: s.focusConceptTitle ?? null,
      status: s.status,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt ? s.endedAt.toISOString() : null,
      attemptsCount: counts.total,
      correctCount: counts.correct,
      ...(trustSourcesBySession.has(s.id)
        ? { trustSources: Array.from(trustSourcesBySession.get(s.id)!).sort() }
        : {}),
      plan: {
        planId: s.planId ?? null,
        source: planSource,
        intent,
        movesUsed: Array.from(moveSet),
      },
    };
  });

  return {
    cohort: {
      id: cohort.id,
      name: cohort.name,
      grade: cohort.grade,
    },
    student: {
      id: student.id,
      displayName: student.displayName,
      username: student.username ?? "",
      status: student.status,
      sparksTotal: student.sparksTotal ?? 0,
    },
    beliefs: beliefRows.map((b) => ({
      conceptId: b.conceptId,
      title: b.title,
      status: b.status as TeacherStudentDetailResponse["beliefs"][number]["status"],
      reliability: b.reliability as TeacherStudentDetailResponse["beliefs"][number]["reliability"],
      independentN: b.independentN,
      independentCorrectN: b.independentCorrectN,
      activeMisconceptionIds: b.activeMisconceptionIds,
    })),
    practiceStatuses: practiceRows.map((p) => ({
      conceptId: p.conceptId,
      title: p.title,
      status: p.status as PracticeStatus,
    })),
    sessions,
    openFlags: openFlags.map((f) => ({
      id: f.id,
      kind: f.kind,
      summary: f.summary,
      sourceType: f.sourceType,
      sourceId: f.sourceId,
      createdAt: f.createdAt.toISOString(),
    })),
  };
}

export async function listTeacherFlags(
  principal: Principal,
  filters: {
    readonly status?: "open" | "resolved" | "all";
    readonly kind?: string;
    readonly cohortId?: string;
  } = {},
  db: DbClient = getDb(),
): Promise<TeacherFlagsResponse> {
  const conds = [];

  if (filters.status && filters.status !== "all") {
    conds.push(eq(flags.status, filters.status));
  }
  if (filters.kind && filters.kind !== "all") {
    conds.push(eq(flags.kind, filters.kind));
  }

  if (principal.role === "teacher") {
    const repo = createTeacherRepo(principal.userId, db);
    const assignedIds = await repo.getAssignedCohortIds();
    if (assignedIds.length === 0) return { flags: [] };
    if (filters.cohortId) {
      if (!assignedIds.includes(filters.cohortId)) {
        throw new TeacherServiceError("Access denied to this class", 403, "FORBIDDEN");
      }
      conds.push(eq(flags.cohortId, filters.cohortId));
    } else {
      conds.push(inArray(flags.cohortId, assignedIds));
    }
  } else if (principal.role === "staff_admin") {
    if (filters.cohortId) {
      await assertCanAccessCohort(principal, filters.cohortId, db);
      conds.push(eq(flags.cohortId, filters.cohortId));
    } else if (principal.orgId) {
      const orgCohorts = await db
        .select({ id: cohorts.id })
        .from(cohorts)
        .where(eq(cohorts.orgId, principal.orgId));
      const orgIds = orgCohorts.map((c) => c.id);
      if (orgIds.length > 0) {
        conds.push(inArray(flags.cohortId, orgIds));
      } else {
        return { flags: [] };
      }
    }
  } else {
    throw new TeacherServiceError("Forbidden", 403, "FORBIDDEN");
  }

  const rows = await db
    .select({
      flag: flags,
      studentDisplayName: users.displayName,
      cohortName: cohorts.name,
    })
    .from(flags)
    .leftJoin(users, eq(flags.studentId, users.id))
    .leftJoin(cohorts, eq(flags.cohortId, cohorts.id))
    .where(conds.length > 0 ? and(...conds) : undefined)
    .orderBy(desc(flags.createdAt))
    .limit(100);

  const packItemIds = Array.from(
    new Set(rows.filter((r) => r.flag.sourceType === "pack_item").map((r) => r.flag.sourceId)),
  );
  const packItemRows =
    packItemIds.length > 0
      ? await db
          .select({
            id: packItems.id,
            packId: packItems.packId,
            status: packItems.status,
            disputesN: packItems.disputesN,
            prompt: packItems.prompt,
            trustStatus: packItems.trustStatus,
          })
          .from(packItems)
          .where(inArray(packItems.id, packItemIds))
      : [];
  const packItemById = new Map(packItemRows.map((p) => [p.id, p]));
  const approvalRows =
    packItemIds.length > 0
      ? await db
          .select({
            cohortId: classItemApprovals.cohortId,
            packItemId: classItemApprovals.packItemId,
          })
          .from(classItemApprovals)
          .where(inArray(classItemApprovals.packItemId, packItemIds))
      : [];
  const approved = new Set(approvalRows.map((a) => `${a.cohortId}:${a.packItemId}`));

  // Class join amendment: review flags from explore worlds go to staff only.
  const scope = await loadTeacherScope(
    Array.from(new Set(rows.map((r) => r.flag.studentId).filter((v): v is string => !!v))),
    db,
  );
  const visibleFlagIds = new Set(
    (
      await filterTeacherVisibleFlags(
        rows.map((r) => r.flag),
        scope,
        db,
      )
    ).map((f) => f.id),
  );
  const visibleRows = rows.filter((r) => visibleFlagIds.has(r.flag.id));

  const mapped: TeacherFlagDto[] = visibleRows.map((r) => {
    const packItem =
      r.flag.sourceType === "pack_item" ? packItemById.get(r.flag.sourceId) : undefined;
    return {
      id: r.flag.id,
      cohortId: r.flag.cohortId ?? null,
      cohortName: r.cohortName ?? null,
      studentId: r.flag.studentId ?? null,
      studentDisplayName: r.studentDisplayName ?? null,
      kind: r.flag.kind,
      sourceType: r.flag.sourceType,
      sourceId: r.flag.sourceId,
      summary: r.flag.summary,
      status: (r.flag.status === "resolved" ? "resolved" : "open") as "open" | "resolved",
      resolutionNote: r.flag.resolutionNote ?? null,
      resolvedAt: r.flag.resolvedAt ? r.flag.resolvedAt.toISOString() : null,
      createdAt: r.flag.createdAt.toISOString(),
      packItemContext: packItem
        ? {
            packId: packItem.packId,
            packItemId: packItem.id,
            packItemStatus: packItem.status,
            disputesN: packItem.disputesN,
            promptPreview: extractPromptPreview(packItem.prompt),
            trustStatus: packItem.trustStatus,
            classApproved: r.flag.cohortId
              ? approved.has(`${r.flag.cohortId}:${packItem.id}`)
              : false,
            canApproveForClass: principal.role === "teacher" && r.flag.cohortId !== null,
          }
        : null,
    };
  });

  return { flags: mapped };
}

export async function resolveTeacherFlag(
  principal: Principal,
  flagId: string,
  body: ResolveFlagRequest,
  db: DbClient = getDb(),
): Promise<TeacherFlagDto> {
  const [existing] = await db.select().from(flags).where(eq(flags.id, flagId)).limit(1);
  if (!existing) {
    throw new TeacherServiceError("Flag not found", 404, "FLAG_NOT_FOUND");
  }

  if (principal.role === "teacher") {
    if (!existing.cohortId) {
      throw new TeacherServiceError("Access denied to this flag", 403, "FORBIDDEN");
    }
    const repo = createTeacherRepo(principal.userId, db);
    if (!(await repo.isAssignedToCohort(existing.cohortId))) {
      throw new TeacherServiceError("Access denied to this flag", 403, "FORBIDDEN");
    }
    const flagScope = await loadTeacherScope(existing.studentId ? [existing.studentId] : [], db);
    if ((await filterTeacherVisibleFlags([existing], flagScope, db)).length === 0) {
      // Review flags from explore worlds belong to staff; never confirm they exist.
      throw new TeacherServiceError("Flag not found", 404, "FLAG_NOT_FOUND");
    }
    const updated = await repo.resolveFlag(flagId, body.resolutionNote);
    if (!updated) {
      throw new TeacherServiceError("Flag not found", 404, "FLAG_NOT_FOUND");
    }
  } else if (principal.role === "staff_admin") {
    if (existing.cohortId) {
      await assertCanAccessCohort(principal, existing.cohortId, db);
    }
    await db
      .update(flags)
      .set({
        status: "resolved",
        resolvedBy: principal.userId,
        resolvedAt: new Date(),
        resolutionNote: body.resolutionNote ?? null,
      })
      .where(eq(flags.id, flagId));
  } else {
    throw new TeacherServiceError("Forbidden", 403, "FORBIDDEN");
  }

  const list = await listTeacherFlags(principal, { status: "all" }, db);
  const resolved = list.flags.find((f) => f.id === flagId);
  if (!resolved) {
    throw new TeacherServiceError("Flag not found after resolution", 404, "FLAG_NOT_FOUND");
  }
  return resolved;
}
