import { TEACHER_COPY } from "../copy";
import { TOPIC_GATE_REFS } from "../copy";
import { messageRef, refText } from "../message-ref";
import { SERVER_ERRORS } from "../server-errors";
import {
  SOLVE_TUTOR_PROMPT_VERSION,
  SolveRestateOutputSchema,
  SolveTutorOutputSchema,
  buildSolveRestatePrompt,
  buildSolveTutorPrompt,
  checkSolveTutorTurn,
  scrubPii,
  type GenerateResult,
  type LLMProvider,
  type SolveTutorOutput,
  type SolveTutorTurn,
} from "@gaps/ai";
import { CONCEPTS } from "@gaps/content";
import type {
  MessageRef,
  SolveRevealResponse,
  SolveTurnRequest,
  SolveTurnResponse,
  SolveTutorStepType,
} from "@gaps/contracts";
import { and, asc, eq, flags, lt, solveMessages, solveThreads, sql, type DbClient } from "@gaps/db";
import {
  evaluateArithmeticExpression,
  format as formatRational,
  makeId,
  makeUlid,
  type Rational,
} from "@gaps/domain";
import messages from "../../messages/en.json" with { type: "json" };
import { checkStudentAiPermission, createModelCaller, type ModelCaller } from "../ai/gateway";
import { cryptoRng } from "../auth/learner";
import { namesToScrubFor, resolveLearnerSchool } from "../classes/school";
import { log } from "../log";

/**
 * E4.2 (founder decision B7): Solve With Me, recall first, then step by step; the answer only after
 * the learner has tried.
 *
 * Every model call goes through the AI gateway (consent, budget, no-retention terms, kill switches);
 * any refusal drops the thread to guided mode, never an error. Typed text is scrubbed and moderated
 * before any model call. The verified answer is computed here with the exact expression evaluator
 * and never leaves the server before a reveal the policy allows. Threads write no attempts, so they
 * never create mastery evidence; only the "Try one like it" item does.
 */

const T = messages.solve.chat;
const SAFETY_CATEGORY_RE = /self[-_]?harm|violence/i;
const THREAD_TTL_MS = 30 * 24 * 60 * 60 * 1000; // SPEC §20: Solve text is purged after 30 days.
/** SPEC §21: a thread closes after a reveal or 12 tutor turns. */
export const SOLVE_MAX_TUTOR_TURNS = 12;

/**
 * Refusals that mean the model is off for everyone or for this learner today (LLM_PROVIDER=disabled
 * or no confirmed terms, the kill switch, the daily or monthly budget cap, or the provider's credit
 * used up). Solve With Me then shows
 * one line from en.json and offers the learner's practice instead (Session 10, D-I2).
 */
const MODEL_OFF_REASONS: ReadonlySet<string> = new Set([
  "runtime_disabled",
  "kill_switch",
  "daily_limit",
  "disabled",
  "budget_monthly",
  "budget_credit",
]);

export function isModelOffReason(reason: string): boolean {
  return MODEL_OFF_REASONS.has(reason);
}

export const MODEL_OFF_NOTICE: MessageRef = messageRef("solve.chat.modelOff");
/** After this many recall hints the tutor moves on to the steps. */
const MAX_RECALL_HINTS = 3;
const ATTEMPT_RE = /\d|[+\-×÷*/=]/;

export class SolveChatError extends Error {
  readonly statusCode: number;
  readonly code: string;
  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "SolveChatError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface SolveChatDeps {
  readonly provider?: LLMProvider;
  readonly env?: Record<string, string | undefined>;
  readonly now?: () => Date;
}

type ThreadRow = typeof solveThreads.$inferSelect;

/** canReveal (B7): at least 2 learner messages with an attempt, or at least 4 tutor turns. */
export function canRevealThread(t: Pick<ThreadRow, "studentTries" | "tutorTurns">): boolean {
  return t.studentTries >= 2 || t.tutorTurns >= 4;
}

function verifiedOf(
  t: Pick<ThreadRow, "verifiedAnswer">,
): { text: string; value: Rational } | null {
  const raw = t.verifiedAnswer as { text?: unknown } | null;
  if (!raw || typeof raw.text !== "string") return null;
  const value = evaluateArithmeticExpression(raw.text);
  return value ? { text: raw.text, value } : null;
}

async function scrubFor(studentId: string, db: DbClient, text: string): Promise<string> {
  const names = await namesToScrubFor(studentId, db);
  return scrubPii(text, names).replace(/\s+/g, " ").trim().slice(0, 500);
}

/** Moderates scrubbed learner text; raises the staff safety flag for safety categories. */
async function screenLearnerText(params: {
  readonly db: DbClient;
  readonly caller: ModelCaller;
  readonly studentId: string;
  readonly scrubbed: string;
  readonly sourceId: string;
  readonly now: Date;
}): Promise<{ readonly ok: true } | { readonly ok: false; readonly notice: MessageRef }> {
  const mod = await params.caller.moderate(params.scrubbed);
  if (!mod.ok) return { ok: false, notice: messageRef("solve.chat.notSent") };
  if (!mod.flagged) return { ok: true };
  const safety = (mod.categories ?? []).some((c) => SAFETY_CATEGORY_RE.test(c));
  if (safety) {
    const school = await resolveLearnerSchool(params.studentId, params.db);
    await params.db
      .insert(flags)
      .values({
        id: makeId("flag", params.now.getTime(), cryptoRng),
        cohortId: school.cohortId,
        studentId: params.studentId,
        kind: "safety",
        sourceType: "solve_thread",
        sourceId: params.sourceId,
        summary: TEACHER_COPY.flagSummarySolveSafety,
        status: "open",
        createdAt: params.now,
      })
      .onConflictDoNothing();
    log.info("solve.chat.safety_flag", { threadId: params.sourceId });
    return { ok: false, notice: TOPIC_GATE_REFS.safety_concern };
  }
  return { ok: false, notice: messageRef("solve.chat.offTopic") };
}

/** One generate, with one retry on an invalid reply (SPEC §21 step 5). */
async function generateWithRetry<V>(
  call: () => Promise<GenerateResult<V>>,
): Promise<GenerateResult<V>> {
  const first = await call();
  if (first.ok || first.reason !== "invalid_output") return first;
  return call();
}

export type SolveChatStart =
  | { readonly mode: "chat"; readonly threadId: string; readonly restated: string }
  | { readonly mode: "guided"; readonly notice: MessageRef | null };

/**
 * Opens a chat thread for an eligible learner's typed question: scrub → moderate → restate. Any
 * refusal, failure or out-of-scope question returns guided mode.
 */
export async function startSolveChat(params: {
  readonly studentId: string;
  readonly text: string;
  readonly conceptId: string;
  readonly db: DbClient;
  readonly deps?: SolveChatDeps;
}): Promise<SolveChatStart> {
  const { studentId, db } = params;
  const env = params.deps?.env ?? process.env;
  const now = (params.deps?.now ?? (() => new Date()))();

  const permission = await checkStudentAiPermission(studentId, db, env);
  if (!permission.allowed) {
    return {
      mode: "guided",
      notice: isModelOffReason(permission.reason) ? MODEL_OFF_NOTICE : null,
    };
  }

  const threadId = makeId("solveThread", now.getTime(), cryptoRng);
  const scrubbed = await scrubFor(studentId, db, params.text);
  const caller = createModelCaller({ db, studentId, provider: params.deps?.provider, env });
  const screened = await screenLearnerText({
    db,
    caller,
    studentId,
    scrubbed,
    sourceId: threadId,
    now,
  });
  if (!screened.ok) return { mode: "guided", notice: screened.notice };

  const prompt = buildSolveRestatePrompt({
    scrubbedText: scrubbed,
    conceptIds: CONCEPTS.map((c) => c.id),
  });
  const restate = await generateWithRetry(() =>
    caller.generate({
      purpose: "solve_parse",
      system: prompt.system,
      input: prompt.input,
      schema: SolveRestateOutputSchema,
      maxOutputTokens: 200,
      timeoutMs: 8000,
    }),
  );
  if (!restate.ok) {
    log.info("solve.chat.guided", { reason: restate.reason, at: "restate" });
    return { mode: "guided", notice: isModelOffReason(restate.reason) ? MODEL_OFF_NOTICE : null };
  }
  const parsed = SolveRestateOutputSchema.safeParse(restate.value);
  if (!parsed.success || !parsed.data.isMath || !parsed.data.inScope) {
    return { mode: "guided", notice: null };
  }
  const out = parsed.data;
  if (out.problemType === "other") return { mode: "guided", notice: null };

  // The verified answer: arithmetic questions whose expression parses under the restricted grammar,
  // evaluated exactly with Rational. Word problems get none (SPEC §21).
  const value =
    out.problemType === "arithmetic" && out.expression
      ? evaluateArithmeticExpression(out.expression)
      : null;
  const restated = (await scrubFor(studentId, db, out.restated)).slice(0, 300);

  // SPEC §20: Solve text is purged after 30 days (swept here; idempotent).
  await db.delete(solveThreads).where(lt(solveThreads.purgeAfter, now));
  await db.insert(solveThreads).values({
    id: threadId,
    studentId,
    status: "awaiting_confirm",
    restated,
    problemType: out.problemType,
    conceptGuess: CONCEPTS.some((c) => c.id === params.conceptId) ? params.conceptId : null,
    verifiedAnswer: value ? { text: formatRational(value) } : null,
    mode: "chat",
    phase: "recall",
    promptVersion: SOLVE_TUTOR_PROMPT_VERSION,
    purgeAfter: new Date(now.getTime() + THREAD_TTL_MS),
    createdAt: now,
  });
  await db.insert(solveMessages).values({
    id: `slm_${makeUlid(now.getTime(), cryptoRng)}`,
    threadId,
    role: "student",
    text: scrubbed,
    createdAt: now,
  });
  return { mode: "chat", threadId, restated };
}

async function loadThread(db: DbClient, studentId: string, threadId: string): Promise<ThreadRow> {
  const [row] = await db
    .select()
    .from(solveThreads)
    .where(and(eq(solveThreads.id, threadId), eq(solveThreads.studentId, studentId)))
    .limit(1);
  // Another learner's thread is indistinguishable from a missing one.
  if (!row) throw new SolveChatError("Not found", 404, "NOT_FOUND");
  return row;
}

function response(
  t: Pick<ThreadRow, "studentTries" | "tutorTurns" | "status">,
  patch: Partial<SolveTurnResponse>,
): SolveTurnResponse {
  return {
    mode: "chat",
    message: null,
    stepType: null,
    canReveal: canRevealThread(t),
    closed: t.status === "closed",
    notice: null,
    noticeRef: null,
    ...patch,
  };
}

async function dropToGuided(
  db: DbClient,
  t: ThreadRow,
  reason: string,
): Promise<SolveTurnResponse> {
  await db.update(solveThreads).set({ mode: "guided" }).where(eq(solveThreads.id, t.id));
  log.info("solve.chat.guided", { reason, at: "turn" });
  if (!isModelOffReason(reason)) return response(t, { mode: "guided" });
  return response(t, {
    mode: "guided",
    notice: refText(MODEL_OFF_NOTICE),
    noticeRef: MODEL_OFF_NOTICE,
  });
}

async function recentTurns(db: DbClient, threadId: string): Promise<SolveTutorTurn[]> {
  const rows = await db
    .select({ role: solveMessages.role, text: solveMessages.text })
    .from(solveMessages)
    .where(eq(solveMessages.threadId, threadId))
    .orderBy(asc(solveMessages.createdAt), asc(solveMessages.id));
  return rows
    .slice(1) // the typed question is already restated
    .map((r) => ({ role: r.role === "student" ? "learner" : "tutor", text: r.text }));
}

/**
 * One tutor turn with the output guards: a rejected turn is regenerated once with the stricter
 * prompt, then replaced by a pre-written hint. Returns null when a gateway gate refused.
 */
async function tutorTurn(params: {
  readonly caller: ModelCaller;
  readonly thread: ThreadRow;
  readonly turns: readonly SolveTutorTurn[];
  readonly latestScrubbed: string | null;
}): Promise<
  | { readonly ok: true; readonly output: SolveTutorOutput; readonly fallback: boolean }
  | { readonly ok: false; readonly reason: string }
> {
  const { thread } = params;
  const verified = verifiedOf(thread);
  const phase = thread.phase === "steps" ? "steps" : "recall";
  for (const strict of [false, true]) {
    const prompt = buildSolveTutorPrompt({
      restated: thread.restated,
      verifiedAnswer: verified?.text ?? null,
      phase,
      hintLevel: thread.recallHints + 1,
      turns: params.turns,
      latestScrubbed: params.latestScrubbed,
      strict,
    });
    const res = await generateWithRetry(() =>
      params.caller.generate({
        purpose: "solve_step",
        system: prompt.system,
        input: prompt.input,
        schema: SolveTutorOutputSchema,
        maxOutputTokens: 200,
        timeoutMs: 8000,
      }),
    );
    if (!res.ok) {
      if (res.reason === "invalid_output") break;
      return { ok: false, reason: res.reason };
    }
    const parsed = SolveTutorOutputSchema.safeParse(res.value);
    if (!parsed.success) continue;
    const guard = checkSolveTutorTurn(parsed.data, verified);
    if (!guard.ok) {
      log.info("solve.chat.turn_rejected", { reason: guard.reason, strict });
      continue;
    }
    if (await params.caller.isFlagged(parsed.data.message)) {
      log.info("solve.chat.turn_rejected", { reason: "moderation", strict });
      continue;
    }
    return { ok: true, output: parsed.data, fallback: false };
  }
  const prewritten: SolveTutorOutput =
    phase === "recall"
      ? { message: T.fallbackRecallHint, stepType: "recall" }
      : { message: T.fallbackStepHint, stepType: "hint" };
  return { ok: true, output: prewritten, fallback: true };
}

/** One learner action in a thread: confirm the restated question, or send a message. */
export async function solveTurn(params: {
  readonly studentId: string;
  readonly threadId: string;
  readonly request: SolveTurnRequest;
  readonly db: DbClient;
  readonly deps?: SolveChatDeps;
}): Promise<SolveTurnResponse> {
  const { studentId, db, request } = params;
  const env = params.deps?.env ?? process.env;
  const now = (params.deps?.now ?? (() => new Date()))();
  let thread = await loadThread(db, studentId, params.threadId);

  if (thread.status === "closed") throw new SolveChatError("Thread closed", 409, "THREAD_CLOSED");
  if (thread.mode === "guided") return response(thread, { mode: "guided" });
  if (request.action === "confirm" && thread.status !== "awaiting_confirm") {
    throw new SolveChatError("Already confirmed", 409, "ALREADY_CONFIRMED");
  }
  if (request.action === "message" && thread.status !== "open") {
    throw new SolveChatError(SERVER_ERRORS.confirmFirst, 409, "CONFIRM_FIRST");
  }

  // Every turn re-checks the gateway gates (consent, budget, kill switch, class AI switch).
  const permission = await checkStudentAiPermission(studentId, db, env);
  if (!permission.allowed) return dropToGuided(db, thread, permission.reason);
  const caller = createModelCaller({ db, studentId, provider: params.deps?.provider, env });

  let latestScrubbed: string | null = null;
  if (request.action === "confirm") {
    [thread] = (await db
      .update(solveThreads)
      .set({ status: "open" })
      .where(eq(solveThreads.id, thread.id))
      .returning()) as [ThreadRow];
  } else {
    latestScrubbed = await scrubFor(studentId, db, request.text);
    const screened = await screenLearnerText({
      db,
      caller,
      studentId,
      scrubbed: latestScrubbed,
      sourceId: thread.id,
      now,
    });
    if (!screened.ok) {
      return response(thread, { notice: refText(screened.notice), noticeRef: screened.notice });
    }
    const attempt = ATTEMPT_RE.test(request.text);
    await db.insert(solveMessages).values({
      id: `slm_${makeUlid(now.getTime(), cryptoRng)}`,
      threadId: thread.id,
      role: "student",
      text: latestScrubbed,
      createdAt: now,
    });
    if (attempt) {
      [thread] = (await db
        .update(solveThreads)
        .set({ studentTries: sql`${solveThreads.studentTries} + 1` })
        .where(eq(solveThreads.id, thread.id))
        .returning()) as [ThreadRow];
    }
  }

  const turns = await recentTurns(db, thread.id);
  const result = await tutorTurn({ caller, thread, turns, latestScrubbed });
  if (!result.ok) return dropToGuided(db, thread, result.reason);
  const { output } = result;

  // Recall first: the thread moves to the steps once the learner has recalled the key idea (or
  // after the last recall hint).
  let phase = thread.phase;
  let recallHints = thread.recallHints;
  if (phase === "recall") {
    if (output.recalled === true && latestScrubbed !== null) phase = "steps";
    else {
      recallHints += 1;
      if (recallHints >= MAX_RECALL_HINTS) phase = "steps";
    }
  }
  const tutorTurns = thread.tutorTurns + 1;
  const status = tutorTurns >= SOLVE_MAX_TUTOR_TURNS ? "closed" : thread.status;
  await db.insert(solveMessages).values({
    id: `slm_${makeUlid(now.getTime() + 1, cryptoRng)}`,
    threadId: thread.id,
    role: "assistant",
    text: output.message,
    guard: { fallback: result.fallback, stepType: output.stepType },
    createdAt: new Date(now.getTime() + 1),
  });
  [thread] = (await db
    .update(solveThreads)
    .set({ phase, recallHints, tutorTurns, status })
    .where(eq(solveThreads.id, thread.id))
    .returning()) as [ThreadRow];

  return response(thread, {
    message: output.message,
    stepType: output.stepType as SolveTutorStepType,
  });
}

/**
 * "Show me the answer": only once canReveal holds. The revealed value is the verified answer
 * computed on the server; a question without one never gets a final number from Gaps.
 */
export async function revealSolve(params: {
  readonly studentId: string;
  readonly threadId: string;
  readonly db: DbClient;
  readonly now?: Date;
}): Promise<SolveRevealResponse> {
  const thread = await loadThread(params.db, params.studentId, params.threadId);
  if (thread.status === "closed" && thread.revealedAt) {
    throw new SolveChatError("Thread closed", 409, "THREAD_CLOSED");
  }
  if (!canRevealThread(thread)) {
    throw new SolveChatError(SERVER_ERRORS.revealNotYet, 409, "REVEAL_NOT_YET");
  }
  const verified = verifiedOf(thread);
  await params.db
    .update(solveThreads)
    .set({ status: "closed", revealedAt: params.now ?? new Date() })
    .where(eq(solveThreads.id, thread.id));
  if (!verified) {
    return { revealedValue: null, message: T.noVerifiedAnswer, closed: true };
  }
  return {
    revealedValue: verified.text,
    message: T.revealLine.replace("{value}", verified.text),
    closed: true,
  };
}
