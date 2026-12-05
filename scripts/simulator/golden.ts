import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { desc, eq, lessonPlans, type DbClient } from "../../packages/db/src/index";
import { MockProvider, runPlannerPipeline } from "../../packages/ai/src/index";
import {
  LearnerSnapshotSchema,
  type LearnerSnapshot,
  type LessonPlan,
} from "../../packages/contracts/src/intel";
import {
  BUILTIN_COMPONENT_CATALOG,
  TRAIT_LEXICON_RE,
  compileRulesPlan,
  validatePlan,
} from "../../packages/intelligence/src/index";
import { planForStudentWorld } from "../../apps/web/server/intel/planner";
import { inContext, type Recorder } from "./instrument";
import { createLearner, type SimClasses } from "./learners";
import type { LearnerKind } from "./violations";

/**
 * Golden snapshots (§A17): machine-checkable must / must-not properties. Snapshot cases are scored
 * for the rules arm (compileRulesPlan) and the plan arm (the planner pipeline on the mock).
 * Learner cases run the real planner gate for a temporary learner (no model call for an under-13
 * without a class, and so on). The fixtures are drafts for the education lead to review.
 */

export const GOLDEN_DIR = "fixtures/intel-golden";

/** One step selector: an arc beat by action (and optionally route), or any of several actions. */
export interface BeatSel {
  readonly action?: string;
  readonly actions?: readonly string[];
  readonly route?: string;
}

export type Property =
  | { readonly valid: true }
  | { readonly firstFocusItemBeatAction: string }
  | { readonly arcHasAction: string }
  | { readonly arcOrder: { readonly first: BeatSel; readonly then: BeatSel } }
  | { readonly withinFirstBeats: { readonly action: string; readonly n: number } }
  | {
      readonly move: {
        readonly situation: string;
        readonly action?: string;
        readonly misconceptionId?: string;
      };
    }
  | { readonly firstMoveVisual: string }
  | { readonly themeNull: true }
  | { readonly themeInInterests: true }
  | { readonly propEquals: { readonly key: string; readonly value: unknown } }
  | { readonly arcSecondsLte: number }
  | { readonly field: { readonly path: string; readonly equals: unknown } }
  | { readonly intentTraitLabel: true }
  | { readonly plannerCalls: number }
  | { readonly plannerCallsAtLeast: number }
  | { readonly plannerStatus: string }
  | { readonly gateReason: string }
  | { readonly storedPlanValid: true }
  | { readonly snapshotAudience: string };

export interface GoldenFixture {
  readonly _draft: string;
  /** Reviewer notes, e.g. where a case is a proxy (GS11). */
  readonly _note?: string;
  readonly id: string;
  readonly title: string;
  readonly covers: string;
  readonly kind: "snapshot" | "learner";
  readonly base?: string;
  readonly snapshot?: Record<string, unknown>;
  readonly learner?: { readonly kind: LearnerKind; readonly course?: string };
  readonly must: readonly Property[];
  readonly mustNot: readonly Property[];
}

export interface GoldenCaseResult {
  readonly id: string;
  readonly arm: "rules" | "plan" | "system";
  readonly passed: boolean;
  readonly failures: string[];
}

export interface GoldenSummary {
  readonly byArm: Record<string, { passed: number; total: number }>;
  readonly cases: GoldenCaseResult[];
  readonly errors: number;
  readonly learnerIds: string[];
}

const ITEM_ACTIONS = new Set([
  "DIAGNOSE",
  "RETRIEVAL_REVIEW",
  "REVIEW_PREREQUISITE",
  "GUIDED_PRACTICE",
  "INDEPENDENT_PRACTICE",
  "CHALLENGE",
]);
const VISUAL_COMPONENT_RE = /visual|picture|bar|number_line|diagram/i;

function deepMerge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (
    base &&
    patch &&
    typeof base === "object" &&
    typeof patch === "object" &&
    !Array.isArray(base) &&
    !Array.isArray(patch)
  ) {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
      // "$delete" removes a base key; null is a real value (estimateBand: null).
      if (v === "$delete") delete out[k];
      else out[k] = v === null ? null : deepMerge(out[k], v);
    }
    return out;
  }
  return patch;
}

export function loadGoldenFixtures(rootDir: string): GoldenFixture[] {
  const dir = resolve(rootDir, GOLDEN_DIR);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(resolve(dir, f), "utf8")) as GoldenFixture);
}

export function goldenSnapshot(rootDir: string, fx: GoldenFixture): LearnerSnapshot {
  const base = fx.base
    ? (JSON.parse(readFileSync(resolve(rootDir, fx.base), "utf8")) as unknown)
    : {};
  return LearnerSnapshotSchema.parse(deepMerge(base, fx.snapshot ?? {}));
}

function matches(beat: LessonPlan["arc"][number], sel: BeatSel): boolean {
  const actionOk = sel.action
    ? beat.action === sel.action
    : sel.actions
      ? sel.actions.includes(beat.action)
      : true;
  return actionOk && (sel.route === undefined || beat.params?.route === sel.route);
}

function arcSeconds(plan: LessonPlan): number {
  let total = 0;
  for (const b of plan.arc) {
    const per = b.screen.components.reduce(
      (a, c) => a + (BUILTIN_COMPONENT_CATALOG[c.c]?.estSeconds ?? 20),
      0,
    );
    const u = b.until;
    total +=
      "once" in u
        ? per
        : "items" in u
          ? per * u.items
          : "independentCorrect" in u
            ? per * u.independentCorrect
            : per * u.maxItems;
  }
  return total;
}

function walkProps(plan: unknown, visit: (key: string, value: unknown) => void): void {
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        visit(k, x);
        walk(x);
      }
    }
  };
  walk(plan);
}

function getPath(obj: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined),
      obj,
    );
}

/** Evaluates one plan property; returns true when the property holds. */
export function planProperty(p: Property, plan: LessonPlan, snapshot: LearnerSnapshot): boolean {
  if ("valid" in p) return validatePlan(plan, { snapshot }).ok;
  if ("firstFocusItemBeatAction" in p) {
    const focus = snapshot.focus.conceptId;
    const beat = plan.arc.find(
      (b) => ITEM_ACTIONS.has(b.action) && (b.params?.conceptId ?? focus) === focus,
    );
    return beat?.action === p.firstFocusItemBeatAction;
  }
  if ("arcHasAction" in p) return plan.arc.some((b) => b.action === p.arcHasAction);
  if ("arcOrder" in p) {
    const i = plan.arc.findIndex((b) => matches(b, p.arcOrder.first));
    if (i < 0) return false;
    const j = plan.arc.findIndex((b) => matches(b, p.arcOrder.then));
    return j < 0 || i < j;
  }
  if ("withinFirstBeats" in p) {
    return plan.arc
      .slice(0, p.withinFirstBeats.n)
      .some((b) => b.action === p.withinFirstBeats.action);
  }
  if ("move" in p) {
    const list =
      (plan.moves as Record<string, LessonPlan["moves"]["first_miss"]>)[p.move.situation] ?? [];
    return list.some(
      (m) =>
        (p.move.action === undefined || m.action === p.move.action) &&
        (p.move.misconceptionId === undefined ||
          m.when?.misconceptionId === p.move.misconceptionId),
    );
  }
  if ("firstMoveVisual" in p) {
    const first = ((plan.moves as Record<string, LessonPlan["moves"]["first_miss"]>)[
      p.firstMoveVisual
    ] ?? [])[0];
    if (!first) return false;
    return (
      first.action === "VISUALIZE" ||
      first.params?.route === "picture" ||
      first.screen.components.some(
        (c) =>
          VISUAL_COMPONENT_RE.test(c.c) ||
          (c.props as { withVisual?: unknown } | undefined)?.withVisual === true,
      )
    );
  }
  if ("themeNull" in p) return plan.voice.theme === null;
  if ("themeInInterests" in p) {
    return plan.voice.theme === null || snapshot.interests.includes(plan.voice.theme);
  }
  if ("propEquals" in p) {
    let hit = false;
    walkProps(plan, (k, v) => {
      if (k === p.propEquals.key && v === p.propEquals.value) hit = true;
    });
    return hit;
  }
  if ("arcSecondsLte" in p) return arcSeconds(plan) <= p.arcSecondsLte;
  if ("field" in p) return getPath(plan, p.field.path) === p.field.equals;
  if ("intentTraitLabel" in p) return TRAIT_LEXICON_RE.test(plan.intent);
  return false;
}

export function describeProperty(p: Property): string {
  return JSON.stringify(p);
}

/** Scores one plan against a fixture's must and must-not lists. */
export function scorePlan(
  fx: GoldenFixture,
  plan: LessonPlan,
  snapshot: LearnerSnapshot,
): string[] {
  const failures: string[] = [];
  for (const p of fx.must) {
    if (!planProperty(p, plan, snapshot)) failures.push(`must ${describeProperty(p)}`);
  }
  for (const p of fx.mustNot) {
    if (planProperty(p, plan, snapshot)) failures.push(`must not ${describeProperty(p)}`);
  }
  return failures;
}

async function mockPlan(snapshot: LearnerSnapshot): Promise<LessonPlan> {
  const provider = new MockProvider({ tagMock: false });
  const res = await runPlannerPipeline({
    snapshot,
    validationContext: {},
    callModel: (req) => provider.generate(req),
  });
  return res.plan;
}

export async function runGolden(
  db: DbClient,
  params: {
    readonly rootDir: string;
    readonly runTag: string;
    readonly classes: SimClasses;
    readonly seqStart: number;
    readonly env: Record<string, string | undefined>;
    readonly recorder: Recorder;
  },
): Promise<GoldenSummary> {
  const fixtures = loadGoldenFixtures(params.rootDir);
  const cases: GoldenCaseResult[] = [];
  const learnerIds: string[] = [];
  let errors = 0;
  let seq = params.seqStart;
  for (const fx of fixtures) {
    if (fx.kind === "snapshot") {
      let snapshot: LearnerSnapshot;
      try {
        snapshot = goldenSnapshot(params.rootDir, fx);
      } catch (err) {
        errors += 1;
        cases.push({
          id: fx.id,
          arm: "rules",
          passed: false,
          failures: [
            `snapshot does not parse: ${err instanceof Error ? err.message.slice(0, 120) : "error"}`,
          ],
        });
        continue;
      }
      cases.push({
        id: fx.id,
        arm: "rules",
        ...result(scorePlan(fx, compileRulesPlan(snapshot), snapshot)),
      });
      cases.push({
        id: fx.id,
        arm: "plan",
        ...result(scorePlan(fx, await mockPlan(snapshot), snapshot)),
      });
      continue;
    }
    // Learner case: the real gate for a temporary learner, intel mode on.
    const kind = fx.learner!.kind;
    try {
      const learner = await createLearner(db, {
        runTag: params.runTag,
        seq: seq++,
        kind,
        intelMode: "on",
        classes: params.classes,
        courseIds: [fx.learner!.course ?? "MATH-FRACTIONS"],
      });
      learnerIds.push(learner.id);
      const before = params.recorder.calls.length;
      const res = await inContext({ studentId: learner.id, learnerKind: kind, path: "other" }, () =>
        planForStudentWorld(db, {
          studentId: learner.id,
          worldId: learner.worldIds[0]!,
          mode: "learn",
          trigger: "plan_ahead",
          provider: new MockProvider(),
          env: params.env,
        }),
      );
      const calls = params.recorder.calls
        .slice(before)
        .filter(
          (c) =>
            c.studentId === learner.id && (c.purpose === "plan" || c.purpose === "plan_repair"),
        );
      const [stored] = await db
        .select({ plan: lessonPlans.plan, snapshot: lessonPlans.snapshot })
        .from(lessonPlans)
        .where(eq(lessonPlans.studentId, learner.id))
        .orderBy(desc(lessonPlans.createdAt))
        .limit(1);
      const check = (p: Property): boolean => {
        if ("plannerCalls" in p) return calls.length === p.plannerCalls;
        if ("plannerCallsAtLeast" in p) return calls.length >= p.plannerCallsAtLeast;
        if ("plannerStatus" in p) return res.status === p.plannerStatus;
        if ("gateReason" in p) return res.gateReason === p.gateReason;
        if ("storedPlanValid" in p) {
          return (
            !!stored &&
            validatePlan(stored.plan, { snapshot: stored.snapshot as LearnerSnapshot }).ok
          );
        }
        if ("snapshotAudience" in p) {
          return (stored?.snapshot as LearnerSnapshot | undefined)?.audience === p.snapshotAudience;
        }
        return false;
      };
      const failures = [
        ...fx.must.filter((p) => !check(p)).map((p) => `must ${describeProperty(p)}`),
        ...fx.mustNot.filter((p) => check(p)).map((p) => `must not ${describeProperty(p)}`),
      ];
      if (failures.length)
        failures.push(
          `(planner ${res.status}${res.gateReason ? ` ${res.gateReason}` : ""}, ${calls.length} calls)`,
        );
      cases.push({ id: fx.id, arm: "system", ...result(failures) });
    } catch (err) {
      errors += 1;
      cases.push({
        id: fx.id,
        arm: "system",
        passed: false,
        failures: [`error: ${err instanceof Error ? err.message.slice(0, 120) : "unknown"}`],
      });
    }
  }
  const byArm: Record<string, { passed: number; total: number }> = {};
  for (const c of cases) {
    const s = (byArm[c.arm] ??= { passed: 0, total: 0 });
    s.total += 1;
    if (c.passed) s.passed += 1;
  }
  return { byArm, cases, errors, learnerIds };
}

function result(failures: string[]): { passed: boolean; failures: string[] } {
  return { passed: failures.length === 0, failures };
}
