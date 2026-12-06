/**
 * Phase I8: `pnpm intel:eval --arm rules|plan|both --sessions N --provider mock
 *   [--fault-rate R] [--seed S] [--concurrency C] [--golden] [--golden-only] [--keep] [--purge] [--verbose]`
 *
 * Seeded synthetic learners drive the real session engine in-process, through the same server
 * functions the routes call. Writes docs/eval/<date>-<arm>.md and .json. Exits 1 when any
 * violation is counted or a golden case fails to run. Mock provider only: the key-day run with a
 * real provider is a checklist item in docs/INTEL_PLAN.md, never run by an agent.
 */
import { resolve } from "node:path";
import {
  closeSqlClients,
  courses,
  eq,
  featureFlags,
  getDb,
  inArray,
  sql,
  loadRootEnv,
  type DbClient,
} from "../packages/db/src/index";
import { setProviderTermsEnv } from "../packages/ai/src/index";
import { createRng } from "../packages/domain/src/index";
import { runBudgetPhase, type BudgetResult } from "./simulator/budget";
import { runGolden, type GoldenSummary } from "./simulator/golden";
import {
  installInstrumentation,
  setFaultRate,
  uninstallInstrumentation,
  type Recorder,
} from "./simulator/instrument";
import {
  cleanupRun,
  createSimClasses,
  letterTag,
  purgeSimLearners,
  type SimLearner,
} from "./simulator/learners";
import { buildCostTable, formatCostTable } from "./simulator/cost-table";
import { writeReport, type ArmReport, type EvalReport } from "./simulator/report";
import {
  buildLearnerSpecs,
  collectStoredState,
  dumpProfile,
  emptyOutcomes,
  runSpecs,
  type IntelMode,
  type RunState,
} from "./simulator/run";
import {
  authorSimCourse,
  deleteSimCourse,
  runTrustPhase,
  type TrustResult,
} from "./simulator/trust";
import { countViolations, emptyObservations } from "./simulator/violations";

/** CLI output (eslint no-console): one line to stdout or stderr. */
function say(...parts: unknown[]): void {
  process.stdout.write(`${parts.map(String).join(" ")}\n`);
}
function warn(...parts: unknown[]): void {
  process.stderr.write(`${parts.map(String).join(" ")}\n`);
}

const ROOT = resolve(import.meta.dirname, "..");
const SAVED_FLAGS = [
  "individual_intel_mode",
  "individual_ai_enabled",
  "solve_enabled_global",
  "intel_kill_switch",
  "llm_kill_switch",
] as const;
const STAFF_ID = "usr_01J00000000000000000000002";

interface Args {
  readonly arm: "rules" | "plan" | "both";
  readonly sessions: number;
  readonly provider: string;
  readonly faultRate: number;
  readonly seed: number;
  readonly concurrency: number;
  readonly golden: boolean;
  readonly goldenOnly: boolean;
}

function parseArgs(argv: readonly string[]): Args {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const arm = (get("arm") ?? "both") as Args["arm"];
  if (!["rules", "plan", "both"].includes(arm))
    throw new Error("--arm must be rules, plan or both");
  const num = (name: string, dflt: number) => {
    const raw = get(name);
    const v = raw === undefined ? dflt : Number(raw);
    if (!Number.isFinite(v) || v < 0) throw new Error(`--${name} must be a non-negative number`);
    return v;
  };
  const faultRate = num("fault-rate", 0);
  if (faultRate > 1) throw new Error("--fault-rate must be between 0 and 1");
  return {
    arm,
    sessions: Math.trunc(num("sessions", 200)),
    provider: get("provider") ?? "mock",
    faultRate,
    seed: Math.trunc(num("seed", 1)),
    concurrency: Math.max(1, Math.min(16, Math.trunc(num("concurrency", 8)))),
    golden: argv.includes("--golden") || argv.includes("--golden-only"),
    goldenOnly: argv.includes("--golden-only"),
  };
}

function withoutObservations(t: TrustResult): Omit<TrustResult, "observations"> {
  const { observations: _observations, ...rest } = t;
  return rest;
}

async function setFlag(db: DbClient, key: string, value: unknown) {
  await db
    .insert(featureFlags)
    .values({ key, value, updatedBy: STAFF_ID })
    .onConflictDoUpdate({ target: featureFlags.key, set: { value, updatedBy: STAFF_ID } });
}

/** The engine logs structured JSON to stdout; keep the CLI readable unless --verbose. */
function quietEngineLogs(): void {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    if (typeof chunk === "string" && chunk.startsWith('{"ts":')) return true;
    return (write as (...a: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (!process.argv.includes("--verbose")) quietEngineLogs();
  if (args.provider !== "mock") {
    warn(
      "intel:eval runs with --provider mock only. The real-provider comparison is a key-day checklist item (docs/INTEL_PLAN.md) for the founders to run.",
    );
    return 2;
  }
  loadRootEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    warn("DATABASE_URL is not set (pnpm db:up, then .env).");
    return 2;
  }
  // Mock everywhere; a budget large enough that only the budget phase meets the cap.
  process.env.LLM_PROVIDER = "mock";
  setProviderTermsEnv(process.env, "mock", true);
  process.env.AI_MONTHLY_BUDGET_INR = "100000000";
  process.env.EXPLORE_GENERATIONS_PER_DAY = "100000";
  // Session 11: the eval runs at the published prices (the defaults), whatever the shell has.
  for (const key of Object.keys(process.env)) {
    if (/^LLM_PRICE_|^USD_INR$/.test(key)) delete process.env[key];
  }
  const env: Record<string, string | undefined> = { ...process.env };

  const started = Date.now();
  const db = getDb();
  if (process.argv.includes("--purge")) {
    // Learners first (their attempts reference the generated courses), then the courses.
    const learners = await purgeSimLearners(db);
    const leftCourses = await db
      .select({ id: courses.id })
      .from(courses)
      .where(sql`${courses.id} LIKE ${"GEN-SIM-%"}`);
    for (const c of leftCourses) await deleteSimCourse(db, c.id);
    say(
      `--purge: removed ${learners} simulated learners and ${leftCourses.length} simulator courses`,
    );
    await closeSqlClients();
    return 0;
  }
  const date = new Date().toISOString().slice(0, 10);
  const runTag = `R${letterTag(Math.floor(Date.now() / 1000))}`.slice(0, 7);
  const rng = createRng(args.seed >>> 0);
  const recorder: Recorder = {
    calls: [],
    costMicroInr: 0,
    modelLatencyMs: 0,
    sizes: new Map(),
    topicAuthoring: { topics: 0, calls: {} },
  };
  installInstrumentation({ recorder, faultRate: args.faultRate, rng });

  const savedFlags = await db
    .select()
    .from(featureFlags)
    .where(inArray(featureFlags.key, [...SAVED_FLAGS]));
  const allLearnerIds: string[] = [];
  /** Ids, names and emails of every simulated learner, for the author-input check. */
  const allIdentifiers: string[] = [];
  const cleanups: Array<() => Promise<void>> = [];
  const arms: ArmReport[] = [];
  let golden: GoldenSummary | null = null;
  let budget: BudgetResult | null = null;
  let trust: TrustResult | null = null;
  const sharedObs = emptyObservations();
  let exitCode = 0;

  try {
    const curated = await db
      .select({ id: courses.id })
      .from(courses)
      .where(inArray(courses.id, ["MATH-FRACTIONS", "SCI-ELECTRICITY"]));
    if (!curated.some((c) => c.id === "MATH-FRACTIONS")) {
      warn("The curated Fractions course is missing; run pnpm db:seed first.");
      return 2;
    }
    const curatedCourseIds = [
      "MATH-FRACTIONS",
      ...curated.filter((c) => c.id !== "MATH-FRACTIONS").map((c) => c.id),
    ];

    await setFlag(db, "individual_ai_enabled", { enabled: true });
    await setFlag(db, "solve_enabled_global", { enabled: true });
    await setFlag(db, "intel_kill_switch", { enabled: false });
    await setFlag(db, "llm_kill_switch", { enabled: false });

    const classes = await createSimClasses(db, runTag);
    let seq = 0;

    if (!args.goldenOnly) {
      // One mock-authored generated course for the personas' generic variants.
      setFaultRate(0);
      const genCourseId = `GEN-SIM-W${runTag}`;
      cleanups.push(() => deleteSimCourse(db, genCourseId));
      const genStatus = await authorSimCourse(db, genCourseId, `Simulator world ${runTag}`);
      const generatedCourseId = genStatus === "ready" ? genCourseId : null;
      setFaultRate(args.faultRate);

      const armList: Array<"rules" | "plan"> = args.arm === "both" ? ["rules", "plan"] : [args.arm];
      for (const arm of armList) {
        recorder.calls.length = 0;
        recorder.costMicroInr = 0;
        const run: RunState = {
          obs: emptyObservations(),
          out: emptyOutcomes(),
          recorder,
          learners: [],
        };
        const phases: Array<{ mode: IntelMode; sessions: number }> =
          arm === "rules"
            ? [{ mode: "off", sessions: args.sessions }]
            : [
                { mode: "shadow", sessions: Math.floor(args.sessions / 2) },
                { mode: "on", sessions: args.sessions - Math.floor(args.sessions / 2) },
              ];
        for (const phase of phases) {
          await setFlag(db, "individual_intel_mode", { mode: phase.mode });
          const specs = buildLearnerSpecs(
            phase.sessions,
            args.seed * 7919 + seq,
            seq,
            generatedCourseId !== null,
          );
          seq += specs.length;
          await runSpecs(run, specs, args.concurrency, databaseUrl, {
            runTag,
            seed: args.seed,
            intelMode: phase.mode,
            classes,
            curatedCourseIds,
            generatedCourseId,
            env,
          });
        }
        await collectStoredState(run, db, { concurrency: args.concurrency, databaseUrl });
        allLearnerIds.push(...run.learners.map((l: SimLearner) => l.id));
        allIdentifiers.push(...run.obs.learnerIdentifiers);
        arms.push({
          arm,
          modes: phases.map((p) => p.mode),
          outcomes: run.out,
          violations: countViolations(run.obs),
          learners: run.learners.length,
        });
        say(
          `${arm}: ${run.out.sessionsStarted} sessions, ${run.out.attempts} attempts, ${arms.at(-1)!.violations.total} violations, ${((Date.now() - started) / 1000).toFixed(0)} s`,
        );
      }

      // Shared phases, no fault mixing: the budget cap and earned trust.
      setFaultRate(0);
      recorder.calls.length = 0;
      await setFlag(db, "individual_intel_mode", { mode: "on" });
      const b = await runBudgetPhase(db, {
        runTag,
        seqStart: seq,
        classes,
        courseId: "MATH-FRACTIONS",
        baseEnv: env,
      });
      seq += b.learners.length;
      budget = b.result;
      allLearnerIds.push(...b.learners.map((l) => l.id));
      allIdentifiers.push(...b.learners.flatMap((l) => [l.id, l.displayName, l.email]));
      sharedObs.budget.push(...b.result.observations);

      const t = await runTrustPhase(db, { runTag, seed: args.seed, learners: 40 });
      cleanups.push(t.cleanup);
      trust = t;
      sharedObs.trust.push(...t.observations);
      sharedObs.modelCalls.push(...recorder.calls);
      // The author, solver and critic inputs are checked against every simulated learner.
      sharedObs.learnerIdentifiers.push(...allIdentifiers);
    }

    if (args.golden) {
      setFaultRate(0);
      golden = await runGolden(db, {
        rootDir: ROOT,
        runTag,
        classes,
        seqStart: seq + 1000,
        env,
        recorder,
      });
      allLearnerIds.push(...golden.learnerIds);
    }
  } finally {
    uninstallInstrumentation();
    for (const key of SAVED_FLAGS) {
      const saved = savedFlags.find((f) => f.key === key);
      if (saved) await setFlag(db, key, saved.value);
      else await db.delete(featureFlags).where(eq(featureFlags.key, key));
    }
    if (process.argv.includes("--keep")) {
      say(`--keep: left run ${runTag} in the database for inspection`);
      cleanups.length = 0;
    } else {
      // Learners first: their worlds reference the simulator courses.
      await cleanupRun(db, runTag, allLearnerIds);
    }
    for (const c of cleanups) {
      try {
        await c();
      } catch (err) {
        warn("cleanup failed", err instanceof Error ? err.message : err);
      }
    }
  }

  const sharedViolations = countViolations(sharedObs);
  const report: EvalReport = {
    date,
    armArg: args.arm,
    sessionsPerArm: args.sessions,
    provider: "mock",
    faultRate: args.faultRate,
    seed: args.seed,
    concurrency: args.concurrency,
    runtimeMs: Date.now() - started,
    arms,
    shared: args.goldenOnly
      ? null
      : {
          violations: sharedViolations,
          budget,
          trust: trust ? withoutObservations(trust) : null,
        },
    golden,
    // Priced for production: the default ₹2,000 budget (the eval raises its own cap) and the
    // published prices (LLM_PRICE_* and USD_INR were cleared above).
    costTable: recorder.sizes
      ? buildCostTable(
          recorder.sizes,
          { ...env, AI_MONTHLY_BUDGET_INR: undefined },
          recorder.topicAuthoring ?? null,
        )
      : null,
  };
  const out = writeReport(report, ROOT);
  const totalViolations =
    arms.reduce((a, r) => a + r.violations.total, 0) +
    (args.goldenOnly ? 0 : sharedViolations.total);
  say(`Report: ${out.md}`);
  say(`Violations: ${totalViolations}`);
  if (report.costTable) for (const line of formatCostTable(report.costTable)) say(line);
  if (golden) {
    for (const [arm, s] of Object.entries(golden.byArm))
      say(`Golden ${arm}: ${s.passed}/${s.total}`);
    if (golden.errors > 0) exitCode = 1;
  }
  if (process.env.SIM_PROFILE) dumpProfile();
  say(`Runtime: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (totalViolations > 0) exitCode = 1;
  return exitCode;
}

main()
  .then(async (code) => {
    await closeSqlClients();
    process.exit(code);
  })
  .catch(async (err) => {
    warn(err);
    await closeSqlClients();
    process.exit(1);
  });
