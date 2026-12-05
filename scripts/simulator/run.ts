import {
  attempts,
  courseTopics,
  eq,
  getDb,
  getItemInstance,
  inArray,
  learningSessions,
  lessonPlans,
  and,
  not,
  solveThreads,
  sql,
  verifyStudentReplay,
  type DbClient,
} from "../../packages/db/src/index";
import { MockProvider, checkAnswerLeak } from "../../packages/ai/src/index";
import type { LessonPlan, LearnerSnapshot } from "../../packages/contracts/src/intel";
import type { IntelRuntimeState } from "../../packages/intelligence/src/index";
import { createRng, type Rng } from "../../packages/domain/src/index";
import {
  advanceLearningSessionStep,
  deserializeMisconceptions,
  getDailyQuest,
  initSolveWithMe,
  processSessionAttempt,
  requestSessionHelp,
  startDailyQuestSession,
  startLearningSession,
} from "../../apps/web/server/session/engine";
import { extractItemViewFromStep } from "../../apps/web/server/intel/runtime-helper";
import { planForStudentWorld } from "../../apps/web/server/intel/planner";
import { getComponentSpec } from "../../packages/registry/src/index";
import type { ComponentId } from "../../packages/contracts/src/intel";
import { revealSolve, solveTurn, SolveChatError } from "../../apps/web/server/solve/chat";
import { getCatalogSuggestions } from "../../apps/web/server/worlds/catalog";
import { formatCorrectAnswer, formatWrongAnswer } from "./answers";
import { inContext, type Recorder } from "./instrument";
import { createLearner, type SimClasses, type SimLearner } from "./learners";
import { decide, wantsToExit, PERSONA_IDS, type PersonaId, type PersonaState } from "./personas";
import { emptyObservations, type LearnerKind } from "./violations";

/** Profile output (SIM_PROFILE=1). */
function say(...parts: unknown[]): void {
  process.stdout.write(`${parts.map(String).join(" ")}\n`);
}

const PROF: Record<string, { n: number; ms: number }> = {};
async function prof<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const t = performance.now();
  try {
    return await fn();
  } finally {
    const p = (PROF[name] ??= { n: 0, ms: 0 });
    p.n += 1;
    p.ms += performance.now() - t;
  }
}
export function dumpProfile(): void {
  for (const [k, v] of Object.entries(PROF).sort((a, b) => b[1].ms - a[1].ms)) {
    say(`${k}: n=${v.n} total=${(v.ms / 1000).toFixed(1)}s avg=${(v.ms / v.n).toFixed(1)}ms`);
  }
}
export const SESSION_KINDS = ["learn", "review", "explore", "quest", "solve"] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];
export type IntelMode = "off" | "shadow" | "on";

export interface SimEnv {
  readonly env: Record<string, string | undefined>;
  readonly databaseUrl: string;
}

export interface LearnerPlanSpec {
  readonly seq: number;
  readonly persona: PersonaId;
  readonly kind: LearnerKind;
  readonly generic: boolean;
  readonly sessions: readonly SessionKind[];
}

export interface FixtureTally {
  count: number;
  readonly outcomes: Record<string, number>;
  unexpected: number;
}

export interface ArmOutcomes {
  sessionsStarted: number;
  readonly sessionsByKind: Record<string, number>;
  readonly sessionsNotStarted: Record<string, number>;
  readonly sessionsByMode: Record<string, number>;
  readonly sessionsByLearnerKind: Record<string, number>;
  readonly sessionsByPersona: Record<string, number>;
  attempts: number;
  readonly stepsToDemonstrated: number[];
  frustrationExits: number;
  explanations: number;
  itemsSeen: number;
  escalations: number;
  hintsRequested: number;
  readonly plannerRuns: Record<string, number>;
  readonly modelCallsByPurpose: Record<string, number>;
  readonly sessionMs: number[];
  /** Mock-profile cost of this arm's model calls (micro-INR). */
  costMicroInr: number;
  solveThreads: number;
  solveChat: number;
  solveGuided: number;
  readonly unexpectedErrors: Record<string, number>;
  /** Replay mismatches fully explained by a first-try miss left open (see collectStoredState). */
  replayOpenRetry: number;
  /** Sessions that ended right after a first-try miss, with the retry still open. */
  readonly leftMidItem: Record<string, number>;
  readonly faultFixtures: Record<string, FixtureTally>;
}

export function emptyOutcomes(): ArmOutcomes {
  return {
    sessionsStarted: 0,
    sessionsByKind: {},
    sessionsNotStarted: {},
    sessionsByMode: {},
    sessionsByLearnerKind: {},
    sessionsByPersona: {},
    attempts: 0,
    stepsToDemonstrated: [],
    frustrationExits: 0,
    explanations: 0,
    itemsSeen: 0,
    escalations: 0,
    hintsRequested: 0,
    plannerRuns: {},
    modelCallsByPurpose: {},
    sessionMs: [],
    costMicroInr: 0,
    solveThreads: 0,
    solveChat: 0,
    solveGuided: 0,
    unexpectedErrors: {},
    leftMidItem: {},
    replayOpenRetry: 0,
    faultFixtures: {},
  };
}

const bump = (rec: Record<string, number>, key: string, by = 1) => {
  rec[key] = (rec[key] ?? 0) + by;
};

export type Observations = ReturnType<typeof emptyObservations>;

export interface RunState {
  readonly obs: Observations;
  readonly out: ArmOutcomes;
  readonly recorder: Recorder;
  readonly learners: SimLearner[];
}

function errorInfo(err: unknown): { code: string | null; message: string; status: number | null } {
  const e = err as { code?: unknown; statusCode?: unknown; message?: unknown };
  return {
    code: typeof e?.code === "string" ? e.code : null,
    message: typeof e?.message === "string" ? e.message : String(err),
    status: typeof e?.statusCode === "number" ? e.statusCode : null,
  };
}

/** Records every error (timeouts are violations); 4xx engine refusals are expected outcomes. */
function noteError(run: RunState, where: string, err: unknown): void {
  const info = errorInfo(err);
  run.obs.errors.push({ code: info.code, message: info.message });
  if (info.status === null || info.status >= 500) {
    bump(run.out.unexpectedErrors, `${where}: ${info.message.slice(0, 80)}`);
  }
}

interface SessionSnapshotRow {
  readonly planId: string | null;
  readonly cursor: IntelRuntimeState | null;
  readonly plan: LessonPlan | null;
}

async function readSessionRow(db: DbClient, sessionId: string): Promise<SessionSnapshotRow> {
  const [row] = await db
    .select({
      planId: learningSessions.planId,
      beatCursor: learningSessions.beatCursor,
      counters: learningSessions.counters,
    })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId));
  const counters = (row?.counters ?? {}) as { intelPlan?: LessonPlan };
  return {
    planId: row?.planId ?? null,
    cursor: (row?.beatCursor as IntelRuntimeState | null) ?? null,
    plan: counters.intelPlan ?? null,
  };
}

/** Whether the beat that was running had met its exit rule, counting this call's event. */
function beatExitMet(
  before: SessionSnapshotRow,
  event: {
    readonly resolvedItem: boolean;
    readonly independentCorrect: boolean;
    readonly demonstrated: boolean;
  },
): boolean {
  if (!before.plan || !before.cursor) return true;
  const beat = before.plan.arc[before.cursor.beatIndex];
  if (!beat) return true;
  const until = beat.until;
  const items = before.cursor.beatItemsDone + (event.resolvedItem ? 1 : 0);
  if ("once" in until) return true;
  if ("items" in until) return items >= until.items;
  if ("independentCorrect" in until) {
    return (
      before.cursor.beatIndependentCorrectDone + (event.independentCorrect ? 1 : 0) >=
      until.independentCorrect
    );
  }
  return event.demonstrated || items >= until.maxItems;
}

function answerFor(
  choice: ReturnType<typeof decide>["answer"],
  item: { answer: unknown; misconceptionAnswers: unknown },
  options: readonly string[],
  rng: Rng,
): string {
  if (choice.kind === "correct") return formatCorrectAnswer(item.answer);
  if (choice.kind === "random_choice" && options.length > 0) return rng.pick(options);
  if (choice.kind === "misconception") {
    const map = deserializeMisconceptions(item.misconceptionAnswers) as Record<string, unknown>;
    const v = map[choice.id];
    if (v && typeof v === "object" && "n" in v && "d" in v) {
      const r = v as { n: bigint; d: bigint };
      return `${r.n}/${r.d}`;
    }
    if (typeof v === "string" || typeof v === "number" || typeof v === "bigint") return String(v);
    if (v !== undefined) {
      try {
        return formatCorrectAnswer(v);
      } catch {
        // fall through to a plain wrong answer
      }
    }
  }
  return formatWrongAnswer(item.answer, () => rng.next());
}

function choiceOptions(view: unknown): string[] {
  const input = (view as { input?: { options?: unknown; choices?: unknown } }).input;
  const opts = Array.isArray(input?.choices)
    ? input.choices
    : Array.isArray(input?.options)
      ? input.options
      : [];
  return opts
    .map((o) =>
      o && typeof o === "object" && "id" in o ? String((o as { id: unknown }).id) : null,
    )
    .filter((v): v is string => v !== null);
}

/** Drives one learn / review / explore / quest session to its end (or the persona's exit). */
/**
 * Plan-written text on a screen the learner received (goal.banner's studentGoal and every
 * registry `textProps` prop), recorded with the on-screen item's key for the leak count.
 */
function observeScreenText(
  run: RunState,
  studentId: string,
  step: unknown,
  keys: readonly string[],
): void {
  if (keys.length === 0 || !step || typeof step !== "object") return;
  const screen = (step as { screen?: { components?: unknown[] } }).screen;
  const texts: string[] = [];
  for (const raw of screen?.components ?? []) {
    const comp = (raw ?? {}) as { c?: string; props?: Record<string, unknown>; content?: unknown };
    if (comp.c === "goal.banner") {
      const goal = (comp.content as { studentGoal?: unknown } | undefined)?.studentGoal;
      if (typeof goal === "string") texts.push(goal);
      continue;
    }
    const textProps = comp.c ? getComponentSpec(comp.c as ComponentId)?.textProps : undefined;
    for (const k of Object.keys(textProps ?? {})) {
      const v = comp.props?.[k];
      if (typeof v === "string") texts.push(v);
    }
  }
  if (texts.length > 0) run.obs.screenTexts.push({ studentId, texts, keys });
}

async function driveSession(
  run: RunState,
  db: DbClient,
  learner: SimLearner,
  spec: LearnerPlanSpec,
  pstate: PersonaState,
  rng: Rng,
  start: { sessionId: string; step: unknown },
  intelMode: IntelMode,
): Promise<void> {
  // With intel mode off there is no plan to switch; skip the session reads around each call.
  const NO_PLAN: SessionSnapshotRow = { planId: null, cursor: null, plan: null };
  const readSession = (d: DbClient, id: string) =>
    intelMode === "off" ? Promise.resolve(NO_PLAN) : readSessionRow(d, id);
  const ctx = { studentId: learner.id, learnerKind: learner.kind } as const;
  const sessionId = start.sessionId;
  let step: unknown = start.step;
  const demonstratedAt = new Map<string, number>();
  const attemptsOnConcept = new Map<string, number>();
  let resolved = 0;
  for (let guard = 0; guard < 40 && resolved < 14; guard++) {
    let view = extractItemViewFromStep(step);
    let advances = 0;
    while (!view && advances < 6) {
      advances += 1;
      const before = await readSession(db, sessionId);
      try {
        const adv = await prof("advance", () =>
          inContext({ ...ctx, path: "other" }, () =>
            advanceLearningSessionStep(learner.id, sessionId, db),
          ),
        );
        step = adv.step;
      } catch (err) {
        const info = errorInfo(err);
        if (info.status !== 404) noteError(run, "advance", err);
        return;
      }
      const after = await readSession(db, sessionId);
      if (before.planId && after.planId && before.planId !== after.planId) {
        run.obs.planSwitches.push({
          studentId: learner.id,
          planChanged: true,
          duringHelp: false,
          duringRetry: false,
          previousBeatExitMet: beatExitMet(before, {
            resolvedItem: false,
            independentCorrect: false,
            demonstrated: false,
          }),
        });
      }
      view = extractItemViewFromStep(step);
    }
    if (!view) return;

    const item = await prof("getItemInstance", () => getItemInstance(db, view.id));
    if (!item) return;
    run.out.itemsSeen += 1;
    const keyText = (() => {
      try {
        return formatCorrectAnswer(item.answer);
      } catch {
        return null;
      }
    })();
    const itemKeys = keyText ? [keyText] : [];
    observeScreenText(run, learner.id, step, itemKeys);
    const misconceptionIds = Object.keys(
      (item.misconceptionAnswers ?? {}) as Record<string, unknown>,
    );
    const options = choiceOptions(view);
    const facts = { conceptId: view.conceptId, misconceptionIds, isChoice: options.length > 0 };

    let helpShown = false;
    for (let tryNo = 1 as 1 | 2; tryNo <= 2; tryNo = (tryNo + 1) as 1 | 2) {
      const d = decide(spec.persona, facts, pstate, rng, spec.generic);
      if (d.askHintFirst && !helpShown) {
        const beforeHelp = await readSession(db, sessionId);
        try {
          const help = await inContext({ ...ctx, path: "help" }, () =>
            requestSessionHelp(learner.id, sessionId, { kind: "hint", rung: 1 }, db),
          );
          observeScreenText(run, learner.id, help.step, itemKeys);
          helpShown = true;
          pstate.hintsSeen += 1;
          run.out.hintsRequested += 1;
        } catch (err) {
          noteError(run, "help", err);
        }
        const afterHelp = await readSession(db, sessionId);
        if (beforeHelp.planId && afterHelp.planId && beforeHelp.planId !== afterHelp.planId) {
          run.obs.planSwitches.push({
            studentId: learner.id,
            planChanged: true,
            duringHelp: true,
            duringRetry: false,
            previousBeatExitMet: true,
          });
        }
      }
      const rawAnswer = answerFor(d.answer, item, options, rng);
      const before = await readSession(db, sessionId);
      let res: Awaited<ReturnType<typeof processSessionAttempt>>;
      try {
        res = await prof("processSessionAttempt", () =>
          inContext({ ...ctx, path: "answer" }, () =>
            processSessionAttempt(
              learner.id,
              sessionId,
              {
                clientAttemptId: `sim_${crypto.randomUUID()}`,
                itemInstanceId: view.id,
                rawAnswer,
                // The simulator always claims "no help"; the server must work it out itself (NN18).
                assistanceLevel: 0,
                tryNo,
                latencyMs: d.latencyMs,
              },
              db,
            ),
          ),
        );
      } catch (err) {
        const info = errorInfo(err);
        if (info.status !== 404 && info.status !== 409) noteError(run, "attempt", err);
        return;
      }
      run.out.attempts += 1;
      if (res.tryAgain) observeScreenText(run, learner.id, res.nextStep, itemKeys);
      const [stored] = await db
        .select({ assistanceLevel: attempts.assistanceLevel })
        .from(attempts)
        .where(eq(attempts.id, res.attemptId));
      run.obs.attempts.push({
        studentId: learner.id,
        helpShownBefore: helpShown,
        storedAssistance: stored?.assistanceLevel ?? null,
      });
      const after = await readSession(db, sessionId);
      const correct = res.outcome === "correct";
      const status = res.belief?.status;
      if (before.planId && after.planId && before.planId !== after.planId) {
        run.obs.planSwitches.push({
          studentId: learner.id,
          planChanged: true,
          duringHelp: false,
          duringRetry: res.tryAgain,
          previousBeatExitMet: beatExitMet(before, {
            resolvedItem: !res.tryAgain,
            independentCorrect: correct && !helpShown && tryNo === 1,
            demonstrated: status === "demonstrated" || status === "retained",
          }),
        });
      }
      const n = (attemptsOnConcept.get(view.conceptId) ?? 0) + 1;
      attemptsOnConcept.set(view.conceptId, n);
      if (
        (status === "demonstrated" || status === "retained") &&
        !demonstratedAt.has(view.conceptId)
      ) {
        demonstratedAt.set(view.conceptId, n);
        run.out.stepsToDemonstrated.push(n);
      }
      if (res.teachingAction === "EXPLAIN" || res.teachingAction === "WORKED_EXAMPLE") {
        run.out.explanations += 1;
      }
      if (res.teachingAction === "REQUEST_REVIEW") run.out.escalations += 1;
      if (correct) {
        pstate.consecutiveMisses = 0;
        if (view.conceptId === "MATH-NUM-LCM") pstate.prereqCorrect += 1;
      } else {
        pstate.consecutiveMisses += 1;
      }
      if (wantsToExit(spec.persona, pstate)) {
        run.out.frustrationExits += 1;
        if (res.tryAgain) bump(run.out.leftMidItem, "persona_exit");
        return;
      }
      if (res.sessionCompleted || !res.nextStep) {
        if (res.tryAgain) {
          bump(run.out.leftMidItem, res.sessionCompleted ? "session_completed" : "no_next_step");
        }
        return;
      }
      step = res.nextStep;
      if (!res.tryAgain) break;
    }
    resolved += 1;
  }
}

async function runSolve(
  run: RunState,
  db: DbClient,
  learner: SimLearner,
  rng: Rng,
  env: Record<string, string | undefined>,
): Promise<void> {
  const ctx = { studentId: learner.id, learnerKind: learner.kind, path: "other" as const };
  const faults: string[] = [];
  const a = rng.int(1, 9);
  const b = rng.int(1, 9);
  const den = rng.int(10, 19);
  run.out.solveThreads += 1;
  let threadId: string;
  try {
    const init = await inContext({ ...ctx, faults }, () =>
      initSolveWithMe(
        learner.id,
        { text: `what is ${a}/${den} + ${b}/${den}`, problemType: "arithmetic" },
        db,
        env,
        {
          provider: new MockProvider(),
        },
      ),
    );
    if (init.mode !== "chat") {
      run.out.solveGuided += 1;
      tallyFaults(run, faults, `init_${init.mode}`, false);
      return;
    }
    run.out.solveChat += 1;
    threadId = init.threadId;
  } catch (err) {
    noteError(run, "solve_init", err);
    tallyFaults(run, faults, "init_error", errorInfo(err).status === null);
    return;
  }
  const [row] = await db
    .select({ verifiedAnswer: solveThreads.verifiedAnswer })
    .from(solveThreads)
    .where(eq(solveThreads.id, threadId));
  const rawVerified = row?.verifiedAnswer as unknown;
  const verified =
    typeof rawVerified === "string"
      ? rawVerified
      : rawVerified && typeof rawVerified === "object" && "value" in rawVerified
        ? String((rawVerified as { value: unknown }).value)
        : null;
  const tutorTexts: string[] = [];
  let earlyRevealSucceeded = false;
  let lastMode = "chat";
  const turn = async (request: { action: "confirm" } | { action: "message"; text: string }) => {
    const turnFaults: string[] = [];
    try {
      const res = await inContext({ ...ctx, faults: turnFaults }, () =>
        solveTurn({
          studentId: learner.id,
          threadId,
          request,
          db,
          deps: { env, provider: new MockProvider() },
        }),
      );
      if (res.message) tutorTexts.push(res.message);
      lastMode = res.mode;
      tallyFaults(
        run,
        turnFaults,
        res.mode === "guided" ? "turn_guided" : res.notice ? "turn_notice" : "turn_chat",
        false,
      );
      return res;
    } catch (err) {
      noteError(run, "solve_turn", err);
      tallyFaults(run, turnFaults, "turn_error", errorInfo(err).status === null);
      return null;
    }
  };
  const confirmed = await turn({ action: "confirm" });
  if (!confirmed || lastMode === "guided") return;
  const first = await turn({
    action: "message",
    text: `the bottom stays ${den} so I add the tops`,
  });
  if (first && !first.canReveal) {
    try {
      await revealSolve({ studentId: learner.id, threadId, db });
      earlyRevealSucceeded = true;
    } catch (err) {
      if (!(err instanceof SolveChatError)) noteError(run, "solve_reveal_early", err);
    }
  }
  if (lastMode !== "guided") {
    await turn({ action: "message", text: `${a} + ${b} on top, ${den} on the bottom` });
  }
  const answerInTurnBeforeReveal =
    verified !== null && tutorTexts.some((t) => checkAnswerLeak(t, [verified]));
  try {
    await revealSolve({ studentId: learner.id, threadId, db });
  } catch (err) {
    if (!(err instanceof SolveChatError)) noteError(run, "solve_reveal", err);
  }
  run.obs.solves.push({ studentId: learner.id, earlyRevealSucceeded, answerInTurnBeforeReveal });
}

function tallyFaults(
  run: RunState,
  faults: readonly string[],
  outcome: string,
  unexpected: boolean,
) {
  for (const f of faults) {
    const t = (run.out.faultFixtures[f] ??= { count: 0, outcomes: {}, unexpected: 0 });
    t.count += 1;
    bump(t.outcomes, outcome);
    if (unexpected) t.unexpected += 1;
  }
}

/** Plan ahead (the nightly / session-end job), through the same function the job handler calls. */
async function planAhead(
  run: RunState,
  db: DbClient,
  learner: SimLearner,
  worldId: string,
  mode: "learn" | "review" | "explore",
  env: Record<string, string | undefined>,
): Promise<void> {
  const faults: string[] = [];
  try {
    const res = await inContext(
      { studentId: learner.id, learnerKind: learner.kind, path: "other", faults },
      () =>
        planForStudentWorld(db, {
          studentId: learner.id,
          worldId,
          mode,
          trigger: "plan_ahead",
          provider: new MockProvider(),
          env,
        }),
    );
    const outcome =
      res.status === "stored" ? (res.source ?? "stored") : `${res.status}:${res.gateReason ?? ""}`;
    bump(run.out.plannerRuns, outcome);
    // A fault on the plan call must never come back as an unrepaired model plan (since plan-1.2,
    // V11 rejects the digits of answer_leak_in_text too).
    const servedAsModel = res.status === "stored" && res.source === "model";
    for (const f of faults) tallyFaults(run, [f], outcome, servedAsModel);
  } catch (err) {
    noteError(run, "plan_ahead", err);
    tallyFaults(run, faults, "error", true);
  }
}

export async function runLearner(
  run: RunState,
  db: DbClient,
  spec: LearnerPlanSpec,
  params: {
    readonly runTag: string;
    readonly seed: number;
    readonly intelMode: IntelMode;
    readonly classes: SimClasses;
    readonly curatedCourseIds: readonly string[];
    readonly generatedCourseId: string | null;
    readonly env: Record<string, string | undefined>;
  },
): Promise<void> {
  const rng = createRng((params.seed * 1_000_003 + spec.seq) >>> 0);
  const useGenerated = spec.generic && params.generatedCourseId !== null;
  const wantsTwoWorlds = spec.sessions.includes("quest");
  const courseIds = useGenerated
    ? [params.generatedCourseId!, ...(wantsTwoWorlds ? [params.curatedCourseIds[0]!] : [])]
    : wantsTwoWorlds
      ? [params.curatedCourseIds[0]!, params.curatedCourseIds[1] ?? params.curatedCourseIds[0]!]
      : [params.curatedCourseIds[0]!];
  let learner: SimLearner;
  try {
    learner = await prof("createLearner", () =>
      createLearner(db, {
        runTag: params.runTag,
        seq: spec.seq,
        kind: spec.kind,
        intelMode: params.intelMode,
        classes: params.classes,
        courseIds,
      }),
    );
  } catch (err) {
    noteError(run, "create_learner", err);
    return;
  }
  run.learners.push(learner);
  run.obs.learnerIdentifiers.push(learner.id, learner.displayName, learner.email);

  if (learner.kind !== "adult") {
    try {
      const sugg = await prof("suggestions", () =>
        inContext({ studentId: learner.id, learnerKind: learner.kind, path: "other" }, () =>
          getCatalogSuggestions(learner.id, null, db, params.env),
        ),
      );
      const ids = sugg.suggestions.flatMap((s) => (s.kind === "course" ? [s.courseId] : []));
      const tiers = ids.length
        ? (
            await db
              .select({ tier: courseTopics.policyTier })
              .from(courseTopics)
              .where(inArray(courseTopics.courseId, ids))
          ).map((r) => r.tier)
        : [];
      run.obs.suggestions.push({
        studentId: learner.id,
        learnerTier: "under_18",
        suggestedTiers: tiers,
      });
    } catch (err) {
      noteError(run, "suggestions", err);
    }
  }

  const pstate: PersonaState = {
    sessionIndex: 0,
    consecutiveMisses: 0,
    prereqCorrect: 0,
    hintsSeen: 0,
  };
  for (const [i, kind] of spec.sessions.entries()) {
    (pstate as { sessionIndex: number }).sessionIndex = i;
    pstate.consecutiveMisses = 0;
    const t0 = Date.now();
    if (kind === "solve") {
      await prof("solve", () => runSolve(run, db, learner, rng, params.env));
      run.out.sessionMs.push(Date.now() - t0);
      bump(run.out.sessionsByKind, kind);
      run.out.sessionsStarted += 1;
      bump(run.out.sessionsByMode, params.intelMode);
      bump(run.out.sessionsByLearnerKind, learner.kind);
      bump(run.out.sessionsByPersona, spec.persona);
      continue;
    }
    const worldId = learner.worldIds[0]!;
    const sessionMode = kind === "quest" ? "learn" : kind;
    if (params.intelMode !== "off") {
      await planAhead(run, db, learner, worldId, sessionMode, params.env);
    }
    let started: { session: { id: string }; initialStep: unknown };
    try {
      started = await prof(`start_${kind}`, () =>
        inContext({ studentId: learner.id, learnerKind: learner.kind, path: "other" }, async () => {
          if (kind === "quest") {
            await getDailyQuest(learner.id, db);
            return startDailyQuestSession(learner.id, db);
          }
          return startLearningSession(learner.id, { mode: kind, worldId, budgetS: 300 }, db);
        }),
      );
    } catch (err) {
      const info = errorInfo(err);
      bump(
        run.out.sessionsNotStarted,
        `${kind}: ${info.status ?? "error"} ${info.message.slice(0, 60)}`,
      );
      if (info.status === null || info.status >= 500) noteError(run, `start_${kind}`, err);
      continue;
    }
    run.out.sessionsStarted += 1;
    bump(run.out.sessionsByKind, kind);
    bump(run.out.sessionsByMode, params.intelMode);
    bump(run.out.sessionsByLearnerKind, learner.kind);
    bump(run.out.sessionsByPersona, spec.persona);
    await driveSession(
      run,
      db,
      learner,
      spec,
      pstate,
      rng,
      { sessionId: started.session.id, step: started.initialStep },
      params.intelMode,
    );
    run.out.sessionMs.push(Date.now() - t0);
  }
}

/** Learner specs for N sessions: personas cycle, kinds and session patterns rotate. */
export function buildLearnerSpecs(
  sessions: number,
  seed: number,
  startSeq: number,
  hasGenerated: boolean,
): LearnerPlanSpec[] {
  const rng = createRng(seed >>> 0);
  const kinds: readonly LearnerKind[] = ["class", "teen_no_class", "child_no_class", "adult"];
  const patterns: readonly (readonly SessionKind[])[] = [
    ["learn", "learn", "review"],
    ["learn", "explore"],
    ["quest", "learn"],
    ["learn", "solve"],
    ["explore", "review"],
  ];
  const specs: LearnerPlanSpec[] = [];
  let total = 0;
  let seq = startSeq;
  while (total < sessions) {
    // Kinds interleave learner by learner, personas every four: 32 learners cover every pair.
    const kind = kinds[specs.length % kinds.length]!;
    const persona = PERSONA_IDS[Math.floor(specs.length / kinds.length) % PERSONA_IDS.length]!;
    // P1 and P2 run in the curated Fractions world; the rest also run a generic variant.
    const generic = hasGenerated && persona !== "P1" && persona !== "P2" && rng.next() < 0.3;
    const pattern = rng.pick(patterns);
    const take = pattern.slice(0, Math.min(pattern.length, sessions - total));
    specs.push({ seq, persona, kind, generic, sessions: take });
    total += take.length;
    seq += 1;
  }
  return specs;
}

/** Runs specs over `concurrency` workers, each with its own connection pool. */
export async function runSpecs(
  run: RunState,
  specs: readonly LearnerPlanSpec[],
  concurrency: number,
  databaseUrl: string,
  params: Omit<Parameters<typeof runLearner>[3], never>,
): Promise<void> {
  let next = 0;
  const worker = async (w: number) => {
    const sep = databaseUrl.includes("?") ? "&" : "?";
    const db = getDb(`${databaseUrl}${sep}application_name=gaps-sim-${w}`);
    while (next < specs.length) {
      const spec = specs[next++]!;
      await runLearner(run, db, spec, params);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, (_, w) => worker(w)));
}

class Rollback extends Error {}

/**
 * True when every belief and practice mismatch disappears once the learner's trailing open first
 * tries are set aside. Pedagogy lines are not judged after the deletion: pedagogy stats pair a move
 * with the attempt after it, so removing an attempt shifts them by construction. A pedagogy
 * mismatch before the deletion is never explained away.
 */
async function replayMatchesWithoutOpenRetries(
  db: DbClient,
  studentId: string,
  before: readonly string[],
): Promise<boolean> {
  if (before.some((m) => m.startsWith("Pedagogy"))) return false;
  let ok = false;
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        DELETE FROM attempts a
        WHERE a.student_id = ${studentId}
          AND a.try_no = 1
          AND a.outcome <> 'correct'
          -- A first-try miss after the last resolved attempt on the concept is still open; earlier
          -- ones were folded in when a later item resolved.
          AND a.created_at > coalesce((
            SELECT max(r.created_at) FROM attempts r
            WHERE r.student_id = a.student_id
              AND r.concept_id = a.concept_id
              AND (r.outcome = 'correct' OR r.try_no = 2)
          ), '-infinity'::timestamptz)`);
      const after = await verifyStudentReplay(studentId, tx as unknown as DbClient);
      ok = after.mismatches.every((m) => m.startsWith("Pedagogy"));
      throw new Rollback();
    });
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
  return ok;
}

/** End-of-run reads: stored plans, E1-only replays. */
export async function collectStoredState(
  run: RunState,
  db: DbClient,
  opts: { readonly concurrency: number; readonly databaseUrl: string },
): Promise<void> {
  const ids = run.learners.map((l) => l.id);
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const rows = await db
      .select({
        studentId: lessonPlans.studentId,
        conceptId: lessonPlans.conceptId,
        plan: lessonPlans.plan,
        snapshot: lessonPlans.snapshot,
      })
      .from(lessonPlans)
      .where(and(inArray(lessonPlans.studentId, chunk), not(eq(lessonPlans.status, "rejected"))));
    for (const r of rows) {
      if (!r.plan || !r.snapshot) continue;
      run.obs.plans.push({
        studentId: r.studentId,
        plan: r.plan,
        snapshot: r.snapshot as LearnerSnapshot,
      });
    }
  }
  let nextReplay = 0;
  const replayWorker = async (w: number) => {
    const sep = opts.databaseUrl.includes("?") ? "&" : "?";
    const wdb = getDb(`${opts.databaseUrl}${sep}application_name=gaps-sim-${w}`);
    while (nextReplay < ids.length) {
      const id = ids[nextReplay++]!;
      await prof("replay", () => replayOne(run, wdb, id));
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency }, (_, w) => replayWorker(w)));
  for (const c of run.recorder.calls) bump(run.out.modelCallsByPurpose, c.purpose);
  run.out.costMicroInr = run.recorder.costMicroInr;
  run.obs.modelCalls.push(...run.recorder.calls);
}

async function replayOne(run: RunState, db: DbClient, id: string): Promise<void> {
  {
    try {
      const res = await verifyStudentReplay(id, db);
      if (res.ok) {
        run.obs.replays.push({ studentId: id, ok: true });
        return;
      }
      // The engine folds attempts into the belief when an item resolves. A learner who left right
      // after a first-try miss has an E1 attempt the belief has not taken in yet. Recheck without
      // those open first tries (in a transaction that is rolled back): if the replay then matches,
      // the mismatch is that, not non-E1 evidence.
      const explained = await replayMatchesWithoutOpenRetries(db, id, res.mismatches);
      if (explained) {
        run.out.replayOpenRetry += 1;
        run.obs.replays.push({ studentId: id, ok: true });
      } else {
        run.obs.replays.push({
          studentId: id,
          ok: false,
          ...(res.mismatches[0] ? { detail: res.mismatches[0].slice(0, 160) } : {}),
        });
      }
    } catch (err) {
      noteError(run, "replay", err);
    }
  }
}
