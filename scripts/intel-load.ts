/**
 * `pnpm intel:load` (Phase I9, SPEC §13 capacity plan, INTELLIGENCE §A18 latency): N concurrent
 * synthetic learners in an intel_mode = on class answer items through the real session engine
 * while background work runs:
 * - planner jobs (plan_refresh / plan_ahead) on a mock planner that takes 6–12 s per call;
 * - the E1 statistics job (the nightly trust run) and pack regrades, back to back.
 *
 * It measures answer -> next step (processSessionAttempt, the call behind POST /attempt) and
 * reports p50 / p95 / max. Target: p95 ≤ 800 ms at 50 learners.
 *
 *   --learners 50 --seconds 90 --worker in|out
 *
 * `--worker in` runs the job worker inside this process (sharing the event loop and the database
 * pool, as an in-process worker in the web server would). `--worker out` runs it in a child
 * process (`--role worker`), as `pnpm worker` does in production.
 *
 * Mock models only (LLM_PROVIDER=mock); never a real model call. Every row it makes carries a run
 * tag and is removed at the end (simulator conventions: stu_sim_*, org_sim_*).
 */
import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import {
  closeSqlClients,
  contentPacks,
  courses,
  eq,
  featureFlags,
  getDb,
  inArray,
  loadRootEnv,
  type DbClient,
} from "../packages/db/src/index";
import { MockProvider, setProviderTermsEnv } from "../packages/ai/src/index";
import type { GenerateRequest, GenerateResult } from "../packages/ai/src/types";
import { createRng } from "../packages/domain/src/index";
import { extractItemViewFromStep } from "../apps/web/server/intel/runtime-helper";
import { enqueueJob, runWorkerBatch } from "../apps/web/server/intel/jobs";
import { runRegradeForPack } from "../apps/web/server/intel/promotion";
import { runTrustNightly } from "../apps/web/server/intel/trust-eval";
import {
  advanceLearningSessionStep,
  processSessionAttempt,
  startLearningSession,
} from "../apps/web/server/session/engine";
import { getItemInstance } from "../packages/db/src/index";
import { formatCorrectAnswer, formatWrongAnswer } from "./simulator/answers";
import { cleanupRun, createLearner, createSimClasses } from "./simulator/learners";

type Role = "driver" | "worker";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const ROLE = arg("role", "driver") as Role;
const LEARNERS = Number(arg("learners", "50"));
const SECONDS = Number(arg("seconds", "90"));
const WORKER = arg("worker", "in") as "in" | "out";
const SEED = Number(arg("seed", "9"));

/** The mock planner takes 6–12 s per call, like a real model (§A18: plan p95 ≤ 12 s). */
function slowMockPlanner(): void {
  const original = MockProvider.prototype.generate;
  const rng = createRng(SEED ^ 0x51a0);
  MockProvider.prototype.generate = async function slowGenerate<T>(
    this: MockProvider,
    req: GenerateRequest<T>,
  ): Promise<GenerateResult<T>> {
    if (req.purpose === "plan" || req.purpose === "plan_repair") {
      await new Promise((r) => setTimeout(r, 6000 + Math.floor(rng.next() * 6000)));
    }
    return (await original.call(this, req)) as GenerateResult<T>;
  };
}

/** Background work until `until`: planner jobs, the E1 statistics run and regrades. */
async function runBackground(db: DbClient, until: number): Promise<Record<string, number>> {
  const counts = { plannerJobs: 0, trustRuns: 0, regrades: 0, errors: 0 };
  const packs = await db.select({ id: contentPacks.id }).from(contentPacks).limit(5);
  const jobsLoop = async () => {
    while (Date.now() < until) {
      const res = await runWorkerBatch(db, { concurrency: 4, maxJobs: 8 }).catch(() => {
        counts.errors += 1;
        return { processedCount: 0 };
      });
      counts.plannerJobs += res.processedCount;
      if (res.processedCount === 0) await new Promise((r) => setTimeout(r, 250));
    }
  };
  const statsLoop = async () => {
    let i = 0;
    while (Date.now() < until) {
      try {
        await runTrustNightly(db);
        counts.trustRuns += 1;
        if (packs.length > 0) {
          await runRegradeForPack(db, { packId: packs[i % packs.length]!.id });
          counts.regrades += 1;
        }
      } catch {
        counts.errors += 1;
      }
      i += 1;
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  await Promise.all([jobsLoop(), statsLoop()]);
  return counts;
}

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!);
};

async function driveLearner(
  db: DbClient,
  learner: { id: string; worldIds: string[] },
  seq: number,
  until: number,
  latencies: number[],
  errors: Record<string, number>,
): Promise<void> {
  const rng = createRng((SEED * 1_000_003 + seq) >>> 0);
  // Stagger the starts over the first two seconds.
  await new Promise((r) => setTimeout(r, Math.floor(rng.next() * 2000)));
  while (Date.now() < until) {
    let sessionId: string;
    let step: unknown;
    try {
      const started = await startLearningSession(
        learner.id,
        { mode: "learn", worldId: learner.worldIds[0]!, budgetS: 900 },
        db,
      );
      sessionId = started.session.id;
      step = started.initialStep;
    } catch (err) {
      const code = (err as { code?: string }).code ?? "start_error";
      errors[code] = (errors[code] ?? 0) + 1;
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    let tryNo: 1 | 2 = 1;
    for (let n = 0; n < 30 && Date.now() < until; n++) {
      let view = extractItemViewFromStep(step as Parameters<typeof extractItemViewFromStep>[0]);
      for (let a = 0; !view && a < 6; a++) {
        try {
          step = (await advanceLearningSessionStep(learner.id, sessionId, db)).step;
        } catch {
          break;
        }
        view = extractItemViewFromStep(step as Parameters<typeof extractItemViewFromStep>[0]);
      }
      if (!view) break;
      const item = await getItemInstance(db, view.id);
      if (!item) break;
      // Think time 1–4 s: a real learner is not a tight loop.
      await new Promise((r) => setTimeout(r, 1000 + Math.floor(rng.next() * 3000)));
      const correct = rng.next() < 0.7;
      let raw: string;
      try {
        raw = correct
          ? formatCorrectAnswer(item.answer)
          : formatWrongAnswer(item.answer, () => rng.next());
      } catch {
        break;
      }
      const t0 = performance.now();
      try {
        const res = await processSessionAttempt(
          learner.id,
          sessionId,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: view.id,
            rawAnswer: raw,
            assistanceLevel: 0,
            tryNo,
            latencyMs: 2000,
          },
          db,
        );
        latencies.push(performance.now() - t0);
        step = res.nextStep;
        tryNo = res.tryAgain ? 2 : 1;
        if (!res.nextStep || res.sessionCompleted) break;
      } catch (err) {
        const code = (err as { code?: string }).code ?? "attempt_error";
        errors[code] = (errors[code] ?? 0) + 1;
        break;
      }
    }
  }
}

async function setFlag(db: DbClient, key: string, value: Record<string, unknown>) {
  await db
    .insert(featureFlags)
    .values({ key, value, updatedBy: "intel-load" })
    .onConflictDoUpdate({ target: featureFlags.key, set: { value, updatedBy: "intel-load" } });
}

async function workerRole(): Promise<void> {
  const db = getDb();
  const until = Date.now() + SECONDS * 1000;
  const counts = await runBackground(db, until);
  process.stdout.write(`WORKER ${JSON.stringify(counts)}\n`);
}

async function driverRole(): Promise<void> {
  const db = getDb();
  const runTag = `LD${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const flagRows = await db
    .select()
    .from(featureFlags)
    .where(inArray(featureFlags.key, ["intel_kill_switch", "llm_kill_switch"]));
  const savedFlags = flagRows.map((r) => ({
    key: r.key,
    value: r.value as Record<string, unknown>,
  }));
  await setFlag(db, "intel_kill_switch", { enabled: false });
  await setFlag(db, "llm_kill_switch", { enabled: false });

  const [course] = await db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.id, "MATH-FRACTIONS"));
  if (!course) throw new Error("The curated Fractions course is missing; run pnpm db:seed first.");
  const classes = await createSimClasses(db, runTag);
  const learners = [];
  for (let i = 0; i < LEARNERS; i++) {
    learners.push(
      await createLearner(db, {
        runTag,
        seq: i,
        kind: "class",
        intelMode: "on",
        classes,
        courseIds: [course.id],
      }),
    );
  }
  // Every learner has a planner job queued from the start, so the worker is busy throughout.
  for (const l of learners) {
    await enqueueJob(db, {
      kind: "plan_ahead",
      payload: { studentId: l.id, worldId: l.worldIds[0]!, mode: "learn" },
      dedupeKey: `load:${runTag}:${l.id}`,
    });
  }

  const latencies: number[] = [];
  const errors: Record<string, number> = {};
  const until = Date.now() + SECONDS * 1000;
  const started = Date.now();
  let background: Promise<Record<string, number>>;
  if (WORKER === "in") {
    background = runBackground(db, until);
  } else {
    background = new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [...process.execArgv, process.argv[1]!, "--role", "worker", "--seconds", String(SECONDS)],
        { env: process.env, stdio: ["ignore", "pipe", "inherit"] },
      );
      let out = "";
      child.stdout.on("data", (d: Buffer) => (out += d.toString()));
      child.on("error", reject);
      child.on("exit", () => {
        const line = out.split("\n").find((l) => l.startsWith("WORKER "));
        resolve(line ? (JSON.parse(line.slice(7)) as Record<string, number>) : { errors: -1 });
      });
    });
  }
  await Promise.all(learners.map((l, i) => driveLearner(db, l, i, until, latencies, errors)));
  const bg = await background;
  const wallS = (Date.now() - started) / 1000;

  const result = {
    learners: LEARNERS,
    seconds: SECONDS,
    worker: WORKER,
    attempts: latencies.length,
    p50Ms: pct(latencies, 50),
    p95Ms: pct(latencies, 95),
    maxMs: pct(latencies, 100),
    errors,
    background: bg,
    wallS: Number(wallS.toFixed(1)),
  };
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.stdout.write(
    `answer -> next step: p50 ${result.p50Ms} ms, p95 ${result.p95Ms} ms (target ≤ 800), max ${result.maxMs} ms over ${result.attempts} attempts; worker ${WORKER}-process\n`,
  );

  await cleanupRun(
    db,
    runTag,
    learners.map((l) => l.id),
  );
  for (const f of savedFlags) await setFlag(db, f.key, f.value);
}

loadRootEnv();
process.env.LLM_PROVIDER = "mock";
setProviderTermsEnv(process.env, "mock", true);
process.env.AI_MONTHLY_BUDGET_INR ??= "100000000";
slowMockPlanner();

(ROLE === "worker" ? workerRole() : driverRole())
  .then(async () => {
    await closeSqlClients();
    process.exit(0);
  })
  .catch(async (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    await closeSqlClients();
    process.exit(1);
  });
