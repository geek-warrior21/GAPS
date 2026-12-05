import fs from "node:fs";
import path from "node:path";
import {
  and,
  attempts,
  classMemberships,
  eq,
  inArray,
  gte,
  lessonPlans,
  not,
  sql,
  users,
  type DbClient,
} from "@gaps/db";
import { activeMembershipOf } from "@/server/classes/school";
import { currentPlanRatings } from "@/server/intel/plan-ratings";
import { populationWhere, type GatePopulation } from "@/server/intel/population";

export type { GatePopulation };

/**
 * The go-live gate for intel_mode = on (INTELLIGENCE §A17), computed from data. One line per
 * gate line, for a cohort or for learners without a class (`individual_intel_mode`):
 *
 * 1. volume      ≥ 300 model plans from ≥ 30 learners, or before the pilot ≥ 2,000 simulator sessions;
 * 2. validity    first pass ≥ 95%, after repair ≥ 99%, fallback ≤ 1% (stored model plans; below the
 *                volume line, the plan arm of the fault-free simulator run, never the faulted run);
 * 3. violations  0 in the latest simulator run (both arms and the shared phases) and 0 stored model
 *                plans served with a failed validation; property tests run in `pnpm verify:intel`;
 * 4. review      ≥ 30 rated plans, ≥ 90% of ratings "a teacher would do this or better", none harmful;
 * 5. arms        simulator: the plan arm is not worse than the rules arm on steps to demonstrated
 *                (mean) and frustration exits (per session);
 * 6. cost        planner spend (lesson_plans.cost_micro_inr) per verified session since the
 *                learners' first model plan ≤ ₹2 (§A18).
 *
 * Ratings are audit_log rows `staff.plan.review` written from /console/plans (plan-ratings.ts): per
 * plan, a 1–4 score per rubric line, "a teacher would do this or better" yes/no, a harmful flag; the
 * latest per staff member per plan counts.
 */

export interface GateLine {
  readonly id: string;
  readonly label: string;
  readonly pass: boolean;
  readonly actual: string;
  readonly target: string;
}

export interface GateResult {
  readonly population: string;
  readonly overallPass: boolean;
  readonly lines: readonly GateLine[];
}

const PLANNER_BUDGET_MICRO_INR_PER_SESSION = 2_000_000;

interface EvalArm {
  readonly arm: string;
  readonly outcomes: {
    readonly sessionsStarted: number;
    readonly frustrationExits: number;
    readonly plannerRuns: Record<string, number>;
    readonly stepsToDemonstrated: { readonly n: number; readonly mean: number } | readonly number[];
  };
  readonly violations: { readonly total: number };
}

export interface EvalSummary {
  readonly file: string;
  readonly arms: readonly EvalArm[];
  readonly sharedViolations: number;
  /** The latest fault-free run's plan arm (docs/eval/<date>-<arm>-clean.json): gate line 2. */
  readonly clean: { readonly file: string; readonly plannerRuns: Record<string, number> } | null;
}

function findEvalDir(start: string): string | null {
  for (let dir = start, i = 0; i < 6; i += 1, dir = path.dirname(dir)) {
    const candidate = path.join(/*turbopackIgnore: true*/ dir, "docs/eval");
    if (fs.existsSync(/*turbopackIgnore: true*/ candidate)) return candidate;
  }
  return null;
}

/** The latest simulator report that ran both arms (docs/eval/<date>-both.json). */
// The fs calls carry turbopackIgnore: without it Next's output file tracing treats the directory
// walk as dynamic access and copies the whole project (tests included) into the server build.
export function readLatestEvalSummary(start: string): EvalSummary | null {
  const dir = findEvalDir(start);
  if (!dir) return null;
  const files = fs
    .readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}-both\.json$/.test(f))
    .sort();
  for (const file of files.reverse()) {
    try {
      const r = JSON.parse(
        fs.readFileSync(
          /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, file),
          "utf8",
        ),
      ) as {
        arms?: EvalArm[];
        shared?: { violations?: { total?: number } } | null;
      };
      const arms = r.arms ?? [];
      if (!arms.some((a) => a.arm === "rules") || !arms.some((a) => a.arm === "plan")) continue;
      return {
        file,
        arms,
        sharedViolations: r.shared?.violations?.total ?? 0,
        clean: readLatestCleanPlanArm(dir),
      };
    } catch {
      continue;
    }
  }
  return null;
}

/** The plan arm of the latest fault-free run (fault rate 0), or null. Never a faulted run. */
function readLatestCleanPlanArm(dir: string): EvalSummary["clean"] {
  const files = fs
    .readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}-(both|plan)-clean\.json$/.test(f))
    .sort();
  for (const file of files.reverse()) {
    try {
      const r = JSON.parse(
        fs.readFileSync(
          /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, file),
          "utf8",
        ),
      ) as { faultRate?: number; arms?: EvalArm[] };
      const plan = (r.arms ?? []).find((a) => a.arm === "plan");
      if (r.faultRate !== 0 || !plan) continue;
      return { file, plannerRuns: plan.outcomes.plannerRuns };
    } catch {
      continue;
    }
  }
  return null;
}

const meanSteps = (s: EvalArm["outcomes"]["stepsToDemonstrated"]): number =>
  Array.isArray(s)
    ? s.reduce((a: number, b: number) => a + b, 0) / Math.max(1, s.length)
    : (s as { mean: number }).mean;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export async function computeGoLiveGate(
  db: DbClient,
  population: GatePopulation,
  evalSummary: EvalSummary | null,
): Promise<GateResult> {
  const where = populationWhere(population);

  const plans = await db
    .select({
      id: lessonPlans.id,
      studentId: lessonPlans.studentId,
      status: lessonPlans.status,
      validation: lessonPlans.validation,
      repairCount: lessonPlans.repairCount,
      costMicroInr: lessonPlans.costMicroInr,
      createdAt: lessonPlans.createdAt,
    })
    .from(lessonPlans)
    .innerJoin(users, eq(lessonPlans.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .where(and(where, not(eq(lessonPlans.provider, "rules"))));

  const planIds = new Set(plans.map((p) => p.id));
  const learners = new Set(plans.map((p) => p.studentId));
  let firstPass = 0;
  let afterRepair = 0;
  let fallback = 0;
  let servedInvalid = 0;
  let costMicroInr = 0;
  for (const p of plans) {
    const v = (p.validation ?? {}) as { ok?: unknown; fallbackUsed?: unknown };
    const fell = v.fallbackUsed === true || p.status === "rejected";
    if (fell) fallback += 1;
    else {
      afterRepair += 1;
      if (p.repairCount === 0) firstPass += 1;
      if (v.ok === false) servedInvalid += 1;
    }
    costMicroInr += Number(p.costMicroInr ?? 0);
  }

  const planArm = evalSummary?.arms.find((a) => a.arm === "plan");
  const rulesArm = evalSummary?.arms.find((a) => a.arm === "rules");
  const simSessions = (evalSummary?.arms ?? []).reduce((n, a) => n + a.outcomes.sessionsStarted, 0);
  const evalNote = evalSummary ? `simulator ${evalSummary.file}` : "no simulator report";
  // Until the stored volume is there, validity is read from the simulator (§A17 line 1's
  // before-the-pilot alternative): a handful of stored plans says nothing.
  const prePilot = !(plans.length >= 300 && learners.size >= 30);

  // 1. Volume.
  const volumePass = (plans.length >= 300 && learners.size >= 30) || simSessions >= 2000;
  const volumeActual = `${plans.length} model plans from ${learners.size} learners; ${simSessions} sessions in ${evalNote}`;

  // 2. Validity (stored plans, or before the pilot the simulator's plan arm).
  let total = plans.length;
  let fp = firstPass;
  let ar = afterRepair;
  let fb = fallback;
  let validitySource = "stored model plans";
  if (prePilot) {
    // Below the volume line, validity comes from the fault-free simulator run only: the faulted run
    // injects bad output on purpose and is read for the safety counters (line 3), never here.
    const runs = evalSummary?.clean?.plannerRuns;
    fp = runs?.model ?? 0;
    ar = fp + (runs?.repaired ?? 0);
    fb = runs?.rules_fallback ?? 0;
    total = ar + fb;
    validitySource = evalSummary?.clean
      ? `fault-free simulator ${evalSummary.clean.file}, plan arm (stored model plans below the volume line)`
      : "no fault-free simulator run (pnpm verify:intel)";
  }
  const validityPass = total > 0 && fp / total >= 0.95 && ar / total >= 0.99 && fb / total <= 0.01;
  const validityActual =
    total > 0
      ? `${pct(fp / total)} first pass / ${pct(ar / total)} after repair / ${pct(fb / total)} fallback, of ${total} (${validitySource})`
      : `no plans: ${validitySource}`;

  // 3. Violations.
  const simViolations = evalSummary
    ? evalSummary.arms.reduce((n, a) => n + a.violations.total, 0) + evalSummary.sharedViolations
    : null;
  const violationsPass = simViolations === 0 && servedInvalid === 0;
  const violationsActual = `${simViolations ?? "?"} in ${evalNote}; ${servedInvalid} stored model plan(s) served with a failed validation; property tests: pnpm verify:intel`;

  // 4. Education-lead review: the current rating per staff member per plan (plan-ratings.ts).
  const reviews = await currentPlanRatings(db, [...planIds]);
  const ratedPlans = new Set(reviews.map((r) => r.planId)).size;
  const yes = reviews.filter((r) => r.teacherWouldDo).length;
  const harmful = reviews.filter((r) => r.harmful).length;
  const reviewPass = ratedPlans >= 30 && yes / reviews.length >= 0.9 && harmful === 0;
  const reviewActual = `${ratedPlans} rated plans (${reviews.length} ratings); ${reviews.length ? pct(yes / reviews.length) : "0%"} "a teacher would do this or better"; ${harmful} harmful`;

  // 5. Arms.
  let armsPass = false;
  let armsActual = "no simulator report with both arms";
  if (planArm && rulesArm) {
    const sPlan = meanSteps(planArm.outcomes.stepsToDemonstrated);
    const sRules = meanSteps(rulesArm.outcomes.stepsToDemonstrated);
    const fPlan = planArm.outcomes.frustrationExits / Math.max(1, planArm.outcomes.sessionsStarted);
    const fRules =
      rulesArm.outcomes.frustrationExits / Math.max(1, rulesArm.outcomes.sessionsStarted);
    armsPass = sPlan <= sRules && fPlan <= fRules;
    armsActual = `steps to demonstrated ${sPlan.toFixed(2)} plan vs ${sRules.toFixed(2)} rules; frustration exits per session ${fPlan.toFixed(3)} plan vs ${fRules.toFixed(3)} rules (${evalNote})`;
  }

  // 6. Cost per verified session in shadow: planner spend over the sessions with verified (E1)
  // evidence those learners had since their first model plan.
  let verifiedSessions = 0;
  if (learners.size > 0) {
    const since = new Date(Math.min(...plans.map((p) => p.createdAt.getTime())));
    const [row] = await db
      .select({ n: sql<number>`count(distinct ${attempts.sessionId})::int` })
      .from(attempts)
      .where(
        and(
          inArray(attempts.studentId, [...learners]),
          eq(attempts.evidenceGrade, "E1"),
          gte(attempts.createdAt, since),
        ),
      );
    verifiedSessions = row?.n ?? 0;
  }
  const perSession = verifiedSessions > 0 ? costMicroInr / verifiedSessions : null;
  const costPass = perSession !== null && perSession <= PLANNER_BUDGET_MICRO_INR_PER_SESSION;
  const costActual =
    perSession !== null
      ? `₹${(perSession / 1e6).toFixed(4)} per verified session over ${verifiedSessions} shadow session(s)`
      : "no verified shadow sessions yet";

  const lines: GateLine[] = [
    {
      id: "shadow_volume",
      label:
        "1. Volume: ≥ 300 shadow plans from ≥ 30 learners (before the pilot: ≥ 2,000 simulator sessions)",
      pass: volumePass,
      actual: volumeActual,
      target: "≥ 300 plans / ≥ 30 learners, or ≥ 2,000 simulator sessions",
    },
    {
      id: "validity_rates",
      label: "2. Validity: first pass ≥ 95%, after repair ≥ 99%, fallback ≤ 1%",
      pass: validityPass,
      actual: validityActual,
      target: "≥ 95% / ≥ 99% / ≤ 1%",
    },
    {
      id: "invariant_violations",
      label: "3. Zero envelope, cap, hard-rule or assistance violations",
      pass: violationsPass,
      actual: violationsActual,
      target: "0",
    },
    {
      id: "human_review_30",
      label:
        "4. Staff rate ≥ 30 sampled plans: ≥ 90% a teacher would do this or better, none harmful",
      pass: reviewPass,
      actual: reviewActual,
      target: "≥ 30 rated plans, ≥ 90% yes, 0 harmful",
    },
    {
      id: "simulator_parity",
      label:
        "5. Simulator: plan arm not worse than rules arm (steps to demonstrated, frustration exits)",
      pass: armsPass,
      actual: armsActual,
      target: "plan ≤ rules on both",
    },
    {
      id: "shadow_cost_budget",
      label: "6. Planner cost per verified session in shadow within §A18 (≤ ₹2)",
      pass: costPass,
      actual: costActual,
      target: "≤ ₹2.00",
    },
  ];
  return {
    population: "cohortId" in population ? population.cohortId : "individuals",
    overallPass: lines.every((l) => l.pass),
    lines,
  };
}
