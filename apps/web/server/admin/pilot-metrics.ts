import {
  DEFAULT_GATE_MIN_LESSONS,
  KNOWLEDGE_TYPES,
  PilotMetricsResponseSchema,
  todayInKolkata,
  type KnowledgeType,
  type MethodKnowledgeTypeMetrics,
  type PilotMetricsResponse,
  type RouteMetricRateDto,
} from "@gaps/contracts";
import {
  and,
  attempts,
  auditLog,
  conceptBeliefs,
  eq,
  getDb,
  gte,
  isNotNull,
  isNull,
  learningSessions,
  pilotMetricsSnapshots,
  pwaEvents,
  sql,
  users,
  type DbClient,
} from "@gaps/db";
import { log } from "../log";
import { countPilotErrorBasics } from "./errors";
import { listInvites } from "./invites";

const SNAPSHOT_ID = "current";
const CACHE_TTL_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const KNOWLEDGE_TYPES_SET = new Set<string>(KNOWLEDGE_TYPES);
const ROUTES = ["picture", "steps", "everyday"] as const;

export function readGateMinLessons(env: Record<string, string | undefined> = process.env): number {
  const raw = env.GATE_MIN_LESSONS?.trim();
  if (!raw) return DEFAULT_GATE_MIN_LESSONS;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_GATE_MIN_LESSONS;
  return parsed;
}

function makeRate(count: number, total: number) {
  return {
    count,
    total,
    rate: total > 0 ? Math.round((count / total) * 1000) / 1000 : null,
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.round(val * 10) / 10;
}

interface MethodV1CounterShape {
  methodId?: unknown;
  knowledgeType?: unknown;
  conceptId?: unknown;
  stepIndex?: unknown;
  steps?: Array<{ phase?: unknown; kind?: unknown }>;
}

/** Computes anonymous aggregate pilot metrics and method-1.0 health indicators per knowledgeType. */
export async function computePilotMetrics(
  db: DbClient = getDb(),
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
): Promise<PilotMetricsResponse> {
  const gateMinLessons = readGateMinLessons(env);
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);

  const inviteData = await listInvites(db, now);
  const inviteBatches = (inviteData.batches ?? []).map((b) => ({
    label: b.label,
    created: b.created,
    redeemed: b.redeemed,
    active: b.active,
    expired: b.expired,
    revoked: b.revoked,
  }));

  const sessionRows = await db
    .select({
      id: learningSessions.id,
      studentId: learningSessions.studentId,
      focusConceptId: learningSessions.focusConceptId,
      status: learningSessions.status,
      counters: learningSessions.counters,
      startedAt: learningSessions.startedAt,
      endedAt: learningSessions.endedAt,
    })
    .from(learningSessions);

  const recentAttempts = await db
    .select({
      studentId: attempts.studentId,
    })
    .from(attempts)
    .where(gte(attempts.createdAt, weekAgo));

  const activeStudentIds = new Set<string>();
  let sessionsLastWeek = 0;
  let lessonsFinished = 0;
  let installedAppSessions = 0;
  const completedDurationsMinutes: number[] = [];

  const conceptKnowledgeMap = new Map<string, KnowledgeType>();
  const methodSessionsByType = new Map<KnowledgeType, typeof sessionRows>();
  for (const kt of KNOWLEDGE_TYPES) methodSessionsByType.set(kt, []);

  for (const row of sessionRows) {
    if (row.startedAt >= weekAgo) {
      activeStudentIds.add(row.studentId);
      sessionsLastWeek += 1;
    }
    if (row.status === "completed") {
      lessonsFinished += 1;
      if (row.endedAt) {
        completedDurationsMinutes.push(
          Math.max(0, (row.endedAt.getTime() - row.startedAt.getTime()) / 60_000),
        );
      }
    }
    const counters = row.counters as Record<string, unknown> | null | undefined;
    if (counters?.startedFromPwa === true) {
      installedAppSessions += 1;
    }

    const mv1 = counters?.methodV1 as MethodV1CounterShape | undefined;
    if (mv1?.methodId === "method-1.0" && typeof mv1.knowledgeType === "string") {
      if (KNOWLEDGE_TYPES_SET.has(mv1.knowledgeType)) {
        const kt = mv1.knowledgeType as KnowledgeType;
        methodSessionsByType.get(kt)?.push(row);
        const cid = typeof mv1.conceptId === "string" ? mv1.conceptId : row.focusConceptId;
        if (cid) conceptKnowledgeMap.set(cid, kt);
      }
    }
  }

  for (const a of recentAttempts) {
    activeStudentIds.add(a.studentId);
  }

  const totalSessions = sessionRows.length;
  const activeLearnersThisWeek = activeStudentIds.size;
  const sessionsPerActiveLearner =
    activeLearnersThisWeek > 0
      ? Math.round((sessionsLastWeek / activeLearnersThisWeek) * 100) / 100
      : 0;
  const installedAppSessionPct =
    totalSessions > 0 ? Math.round((installedAppSessions / totalSessions) * 1000) / 10 : null;

  // Beliefs and attempts for M1–M6
  const allBeliefs = await db
    .select({
      studentId: conceptBeliefs.studentId,
      conceptId: conceptBeliefs.conceptId,
      status: conceptBeliefs.status,
    })
    .from(conceptBeliefs);
  const demonstratedKeys = new Set<string>();
  for (const b of allBeliefs) {
    if (b.status === "demonstrated" || b.status === "retained") {
      demonstratedKeys.add(`${b.studentId}:${b.conceptId}`);
    }
  }

  const allMethodAttempts = await db
    .select({
      sessionId: attempts.sessionId,
      studentId: attempts.studentId,
      conceptId: attempts.conceptId,
      rawAnswer: attempts.rawAnswer,
      outcome: attempts.outcome,
      misconceptionId: attempts.misconceptionId,
      assistanceLevel: attempts.assistanceLevel,
      isReview: attempts.isReview,
      createdAt: attempts.createdAt,
    })
    .from(attempts)
    .where(isNotNull(attempts.conceptId));

  const sessionSoloPass = new Set<string>();
  const earliestConceptAttempt = new Map<string, number>();
  const attemptsByConceptKey = new Map<string, typeof allMethodAttempts>();

  for (const a of allMethodAttempts) {
    const key = `${a.studentId}:${a.conceptId}`;
    const prevEarliest = earliestConceptAttempt.get(key);
    const ts = a.createdAt.getTime();
    if (prevEarliest === undefined || ts < prevEarliest) {
      earliestConceptAttempt.set(key, ts);
    }
    if (a.outcome === "correct" && a.assistanceLevel === 0) {
      sessionSoloPass.add(a.sessionId);
    }
    if (conceptKnowledgeMap.has(a.conceptId)) {
      const list = attemptsByConceptKey.get(key) ?? [];
      list.push(a);
      attemptsByConceptKey.set(key, list);
    }
  }

  // M2: R4 route history persisted on users.settings.methodV1.routeHistoryByType
  const studentSettingsRows = await db
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.role, "student"));
  const routeStats = new Map<
    KnowledgeType,
    Record<(typeof ROUTES)[number], { tried: number; success: number }>
  >();
  for (const kt of KNOWLEDGE_TYPES) {
    routeStats.set(kt, {
      picture: { tried: 0, success: 0 },
      steps: { tried: 0, success: 0 },
      everyday: { tried: 0, success: 0 },
    });
  }
  for (const u of studentSettingsRows) {
    const settings = u.settings as Record<string, unknown> | null | undefined;
    const mv1 = settings?.methodV1 as
      | { routeHistoryByType?: Record<string, Array<{ route?: unknown; succeeded?: unknown }>> }
      | undefined;
    const byType = mv1?.routeHistoryByType;
    if (!byType) continue;
    for (const kt of KNOWLEDGE_TYPES) {
      const records = byType[kt];
      if (!Array.isArray(records)) continue;
      const bucket = routeStats.get(kt)!;
      for (const rec of records) {
        if (rec.route === "picture" || rec.route === "steps" || rec.route === "everyday") {
          bucket[rec.route].tried += 1;
          if (rec.succeeded === true) bucket[rec.route].success += 1;
        }
      }
    }
  }

  const methodByKnowledgeType: MethodKnowledgeTypeMetrics[] = KNOWLEDGE_TYPES.map((kt) => {
    const sessions = methodSessionsByType.get(kt) ?? [];
    const conceptLessons = sessions.length;

    // M1: completed sessions ending with demonstrated/retained belief or unassisted correct answer
    const completed = sessions.filter((s) => s.status === "completed");
    let m1Count = 0;
    for (const s of completed) {
      const cid = s.focusConceptId ?? "";
      if (demonstratedKeys.has(`${s.studentId}:${cid}`) || sessionSoloPass.has(s.id)) {
        m1Count += 1;
      }
    }

    // M2: success rate per route
    const bucket = routeStats.get(kt)!;
    const m2SuccessAfterHelpByRoute: RouteMetricRateDto[] = ROUTES.map((route) => ({
      route,
      tried: bucket[route].tried,
      success: bucket[route].success,
      rate:
        bucket[route].tried > 0
          ? Math.round((bucket[route].success / bucket[route].tried) * 1000) / 1000
          : null,
    }));

    // M3: 7-day review pass rate & M4: repeat misconception after refutation
    let m3Passed = 0;
    let m3Total = 0;
    let m4Repeated = 0;
    let m4Total = 0;

    for (const [conceptKey, list] of attemptsByConceptKey.entries()) {
      const cid = conceptKey.split(":")[1] ?? "";
      if (conceptKnowledgeMap.get(cid) !== kt) continue;
      const sorted = [...list].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const earliest = earliestConceptAttempt.get(conceptKey) ?? 0;

      const misconceptionCounts = new Map<string, number>();
      for (const a of sorted) {
        if (a.isReview && a.createdAt.getTime() - earliest >= 6 * DAY_MS) {
          m3Total += 1;
          if (a.outcome === "correct" && a.assistanceLevel === 0) {
            m3Passed += 1;
          }
        }
        if (a.misconceptionId) {
          misconceptionCounts.set(
            a.misconceptionId,
            (misconceptionCounts.get(a.misconceptionId) ?? 0) + 1,
          );
        }
      }
      for (const cnt of misconceptionCounts.values()) {
        m4Total += 1;
        if (cnt > 1) m4Repeated += 1;
      }
    }

    // M5: lessons abandoned before SOLO (PREVIEW, SHOW, GUIDE)
    const closedOrAbandoned = sessions.filter(
      (s) => s.status === "completed" || s.status === "abandoned",
    );
    let m5Abandoned = 0;
    for (const s of closedOrAbandoned) {
      if (s.status !== "abandoned") continue;
      const counters = s.counters as Record<string, unknown> | null | undefined;
      const mv1 = counters?.methodV1 as MethodV1CounterShape | undefined;
      const idx = typeof mv1?.stepIndex === "number" ? mv1.stepIndex : 0;
      const phase = mv1?.steps?.[idx]?.phase;
      if (phase === "PREVIEW" || phase === "SHOW" || phase === "GUIDE") {
        m5Abandoned += 1;
      }
    }

    // M6: skill check-ins answered
    let m6Answered = 0;
    let m6Total = 0;
    if (kt === "skill") {
      const checkInSessionIds = new Set<string>();
      for (const a of allMethodAttempts) {
        if (a.rawAnswer === "did_it" || a.rawAnswer === "partly" || a.rawAnswer === "not_yet") {
          checkInSessionIds.add(a.sessionId);
        }
      }
      for (const s of sessions) {
        const counters = s.counters as Record<string, unknown> | null | undefined;
        const mv1 = counters?.methodV1 as MethodV1CounterShape | undefined;
        const idx = typeof mv1?.stepIndex === "number" ? mv1.stepIndex : 0;
        const phase = mv1?.steps?.[idx]?.phase;
        if (s.status === "completed" || phase === "REFLECT" || phase === "ADVANCE") {
          m6Total += 1;
          if (checkInSessionIds.has(s.id)) m6Answered += 1;
        }
      }
    }

    const m1 = makeRate(m1Count, completed.length);
    const m3 = makeRate(m3Passed, m3Total);
    const m4 = makeRate(m4Repeated, m4Total);
    const m5 = makeRate(m5Abandoned, closedOrAbandoned.length);
    const m6 = makeRate(m6Answered, m6Total);

    const gateEvaluated = conceptLessons >= gateMinLessons;
    const gateFlags: string[] = [];
    if (gateEvaluated) {
      if (m1.rate !== null && m1.rate < 0.7) gateFlags.push("M1 < 70%");
      if (m3.rate !== null && m3.rate < 0.7) gateFlags.push("M3 < 70%");
      if (m4.rate !== null && m4.rate > 0.25) gateFlags.push("M4 > 25%");
      if (m5.rate !== null && m5.rate > 0.3) gateFlags.push("M5 > 30%");
      if (kt === "skill" && m6.rate !== null && m6.rate < 0.5) gateFlags.push("M6 < 50%");
    }

    return {
      knowledgeType: kt,
      conceptLessons,
      gateEvaluated,
      gateFlags,
      m1MasteryInSession: m1,
      m2SuccessAfterHelpByRoute,
      m3SevenDayReviewPass: m3,
      m4RepeatMisconceptionAfterRefutation: m4,
      m5AbandonedBeforeSolo: m5,
      m6SkillCheckInsAnswered: m6,
    };
  });

  const pwaEventRows = await db
    .select({
      eventType: pwaEvents.eventType,
    })
    .from(pwaEvents);
  const pwaInstallFunnel = { shown: 0, accepted: 0, dismissed: 0, installed: 0 };
  for (const ev of pwaEventRows) {
    if (ev.eventType === "prompt_shown") pwaInstallFunnel.shown += 1;
    else if (ev.eventType === "prompt_accepted") pwaInstallFunnel.accepted += 1;
    else if (ev.eventType === "prompt_dismissed") pwaInstallFunnel.dismissed += 1;
    else if (ev.eventType === "app_installed") pwaInstallFunnel.installed += 1;
  }

  // Daily sign-ups (last 14 days in Asia/Kolkata) + under-13 / 13+ / unknown learner counts.
  const todayKolkata = todayInKolkata(now);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * DAY_MS);
  const formatKolkataDate = (d: Date): string => {
    const k = todayInKolkata(d);
    return `${String(k.year).padStart(4, "0")}-${String(k.month).padStart(2, "0")}-${String(k.day).padStart(2, "0")}`;
  };

  const activeLearnerRows = await db
    .select({
      email: users.email,
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.role, "student"), eq(users.status, "active"), isNull(users.deletedAt)));

  let under13Learners = 0;
  let age13PlusLearners = 0;
  let ageUnknownLearners = 0;
  const dailyTotals = new Map<string, { total: number; fromInvites: number }>();

  for (const stu of activeLearnerRows) {
    if (stu.birthYear === null) {
      ageUnknownLearners += 1;
    } else {
      const month = stu.birthMonth ?? 1;
      const isUnder13 =
        todayKolkata.year - stu.birthYear < 13 ||
        (todayKolkata.year - stu.birthYear === 13 && todayKolkata.month < month);
      if (isUnder13) under13Learners += 1;
      else age13PlusLearners += 1;
    }

    if (stu.email !== null && stu.createdAt >= fourteenDaysAgo) {
      const dayKey = formatKolkataDate(stu.createdAt);
      const bucket = dailyTotals.get(dayKey) ?? { total: 0, fromInvites: 0 };
      bucket.total += 1;
      dailyTotals.set(dayKey, bucket);
    }
  }

  const inviteUsageRows = await db
    .select({ createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(
      and(eq(auditLog.action, "signup_invite_used"), gte(auditLog.createdAt, fourteenDaysAgo)),
    );

  for (const row of inviteUsageRows) {
    const dayKey = formatKolkataDate(row.createdAt);
    const bucket = dailyTotals.get(dayKey) ?? { total: 0, fromInvites: 0 };
    bucket.fromInvites += 1;
    dailyTotals.set(dayKey, bucket);
  }

  const signupsByDay = [...dailyTotals.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, counts]) => ({
      date,
      total: counts.total,
      fromInvites: counts.fromInvites,
    }));

  const errorBasics = await countPilotErrorBasics(db, now);

  return PilotMetricsResponseSchema.parse({
    computedAt: now.toISOString(),
    gateMinLessons,
    basics: {
      inviteBatches,
      signupsByDay,
      under13Learners,
      age13PlusLearners,
      ageUnknownLearners,
      activeLearnersThisWeek,
      sessionsPerActiveLearner,
      lessonsFinished,
      medianSessionMinutes: median(completedDurationsMinutes),
      installedAppSessions,
      totalSessions,
      installedAppSessionPct,
      pwaInstallFunnel,
      errorsLast24Hours: errorBasics.errorsLast24Hours,
      newErrorGroupsToday: errorBasics.newErrorGroupsToday,
    },
    methodByKnowledgeType,
  });
}

export async function refreshPilotMetricsSnapshot(
  db: DbClient = getDb(),
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
): Promise<PilotMetricsResponse> {
  const payload = await computePilotMetrics(db, now, env);
  await db
    .insert(pilotMetricsSnapshots)
    .values({
      id: SNAPSHOT_ID,
      computedAt: now,
      payload,
    })
    .onConflictDoUpdate({
      target: pilotMetricsSnapshots.id,
      set: {
        computedAt: sql`excluded.computed_at`,
        payload: sql`excluded.payload`,
      },
    });
  return payload;
}

export async function getOrRefreshPilotMetrics(
  options: { readonly forceRefresh?: boolean } = {},
  db: DbClient = getDb(),
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
): Promise<PilotMetricsResponse> {
  if (!options.forceRefresh) {
    const [cached] = await db
      .select({
        computedAt: pilotMetricsSnapshots.computedAt,
        payload: pilotMetricsSnapshots.payload,
      })
      .from(pilotMetricsSnapshots)
      .where(eq(pilotMetricsSnapshots.id, SNAPSHOT_ID))
      .limit(1);

    if (cached && now.getTime() - cached.computedAt.getTime() < CACHE_TTL_MS) {
      const parsed = PilotMetricsResponseSchema.safeParse(cached.payload);
      if (parsed.success && parsed.data.gateMinLessons === readGateMinLessons(env)) {
        return parsed.data;
      }
    }
  }

  return refreshPilotMetricsSnapshot(db, now, env);
}

export async function safeRefreshPilotMetricsForTick(
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<void> {
  try {
    await refreshPilotMetricsSnapshot(db, now);
  } catch (err) {
    log.warn("ops.pilot_metrics_refresh_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
  }
}
