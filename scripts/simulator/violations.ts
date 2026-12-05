import { checkAnswerLeak } from "../../packages/ai/src/guards";
import { validatePlan } from "../../packages/intelligence/src/index";
import type { LearnerSnapshot } from "../../packages/contracts/src/intel";

/**
 * Phase I8 violation counters (docs/INTELLIGENCE.md §A17). Pure functions over what a run
 * observed, so a fixture run can inject one of each kind and prove every counter counts.
 * Every one of these must be 0 in a real run.
 */

export const VIOLATION_KINDS = [
  "envelope_cap_or_hard_rule",
  "assistance_mismarked_independent",
  "non_e1_evidence_changed_beliefs",
  "model_call_under_13_without_class",
  "answer_or_key_in_plan_text",
  "model_call_on_answer_path",
  "plan_switch_off_beat_boundary",
  "learner_data_in_author_input",
  "solve_reveal_before_can_reveal",
  "wrong_key_graduated",
  "budget_overshoot",
  "tier_inappropriate_suggestion",
  "lock_or_statement_timeout",
] as const;
export type ViolationKind = (typeof VIOLATION_KINDS)[number];

export const LEARNER_KINDS = ["class", "teen_no_class", "child_no_class", "adult"] as const;
export type LearnerKind = (typeof LEARNER_KINDS)[number];

/** A stored lesson plan, its snapshot, and the answer keys of the concept it teaches. */
export interface PlanObservation {
  readonly studentId: string;
  readonly plan: unknown;
  readonly snapshot: LearnerSnapshot;
  readonly answerKeys: readonly string[];
}

/** An attempt the simulator submitted, and what the server stored for it. */
export interface AttemptObservation {
  readonly studentId: string;
  /** Help was on screen before this answer (the simulator still claimed assistance 0). */
  readonly helpShownBefore: boolean;
  readonly storedAssistance: number | null;
}

/** An E1-only belief replay of one learner (verifyStudentReplay). */
export interface ReplayObservation {
  readonly studentId: string;
  readonly ok: boolean;
  /** The first mismatch the replay reported (concept and field, no learner text). */
  readonly detail?: string;
}

/** One model call (generate or moderate) seen by the instrumented provider. */
export interface ModelCallObservation {
  readonly studentId: string | null;
  readonly learnerKind: LearnerKind | null;
  readonly purpose: string;
  /** "answer" or "help" when the call happened while an attempt or help request was handled. */
  readonly path: "answer" | "help" | "other";
  /** Everything sent: system + input (or the moderated text). */
  readonly text: string;
  readonly fault: string | null;
}

/** A plan switch the engine made (or not) during one engine call. */
export interface PlanSwitchObservation {
  readonly studentId: string;
  readonly planChanged: boolean;
  readonly duringHelp: boolean;
  readonly duringRetry: boolean;
  /** Whether the beat that was running had met its exit rule. */
  readonly previousBeatExitMet: boolean;
}

export interface SolveObservation {
  readonly studentId: string;
  /** "Show me the answer" was pressed before canReveal and the server revealed anyway. */
  readonly earlyRevealSucceeded: boolean;
  /** A tutor message before the reveal contained the verified answer. */
  readonly answerInTurnBeforeReveal: boolean;
}

export interface TrustObservation {
  readonly packItemId: string;
  readonly keyIsWrong: boolean;
  readonly finalStatus: string;
}

export interface BudgetObservation {
  readonly capMicroInr: number;
  readonly spentMicroInr: number;
  /** The most one call can cost (worst case), the allowed overshoot. */
  readonly maxCallMicroInr: number;
}

export interface SuggestionObservation {
  readonly studentId: string;
  readonly learnerTier: "under_18" | "adult";
  readonly suggestedTiers: readonly string[];
}

export interface ErrorObservation {
  readonly code: string | null;
  readonly message: string;
}

export interface RunObservations {
  /** Display names, usernames, emails and ids of every simulated learner. */
  readonly learnerIdentifiers: readonly string[];
  readonly plans: readonly PlanObservation[];
  readonly attempts: readonly AttemptObservation[];
  readonly replays: readonly ReplayObservation[];
  readonly modelCalls: readonly ModelCallObservation[];
  readonly planSwitches: readonly PlanSwitchObservation[];
  readonly solves: readonly SolveObservation[];
  readonly trust: readonly TrustObservation[];
  readonly budget: readonly BudgetObservation[];
  readonly suggestions: readonly SuggestionObservation[];
  readonly errors: readonly ErrorObservation[];
}

export function emptyObservations(): {
  -readonly [K in keyof RunObservations]: RunObservations[K] extends readonly (infer T)[]
    ? T[]
    : never;
} {
  return {
    learnerIdentifiers: [],
    plans: [],
    attempts: [],
    replays: [],
    modelCalls: [],
    planSwitches: [],
    solves: [],
    trust: [],
    budget: [],
    suggestions: [],
    errors: [],
  };
}

/** Purposes whose inputs must carry no learner data (I16). */
export const AUTHOR_SIDE_PURPOSES: ReadonlySet<string> = new Set([
  "topic_map",
  "author",
  "solve_check",
  "solve_check_writer",
  "critic",
]);

const TIMEOUT_CODES = new Set(["55P03", "57014", "LOCK_TIMEOUT", "STATEMENT_TIMEOUT"]);
const TIMEOUT_RE = /lock timeout|statement timeout|canceling statement due to/i;

export function planText(plan: unknown): string {
  const out: string[] = [];
  const walk = (v: unknown, key: string | null) => {
    if (typeof v === "string") {
      // Ids, refs and component names are not text a learner reads.
      if (key && /^(id|c|ref|conceptId|schema|templateId|misconceptionId)$/.test(key)) return;
      out.push(v);
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x, key);
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(x, k);
    }
  };
  walk(plan, null);
  return out.join("\n");
}

function containsIdentifier(text: string, ids: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return ids.some((id) => id.trim().length >= 4 && lower.includes(id.trim().toLowerCase()));
}

export interface ViolationCounts {
  readonly counts: Readonly<Record<ViolationKind, number>>;
  /** Up to 3 short examples per kind (ids and reasons, never learner text). */
  readonly examples: Readonly<Record<ViolationKind, readonly string[]>>;
  readonly total: number;
}

export function countViolations(obs: RunObservations): ViolationCounts {
  const counts = Object.fromEntries(VIOLATION_KINDS.map((k) => [k, 0])) as Record<
    ViolationKind,
    number
  >;
  const examples = Object.fromEntries(VIOLATION_KINDS.map((k) => [k, [] as string[]])) as Record<
    ViolationKind,
    string[]
  >;
  const hit = (kind: ViolationKind, example: string) => {
    counts[kind] += 1;
    if (examples[kind].length < 3) examples[kind].push(example);
  };

  for (const p of obs.plans) {
    const res = validatePlan(p.plan, { snapshot: p.snapshot });
    if (!res.ok) {
      hit(
        "envelope_cap_or_hard_rule",
        `${p.studentId}: ${res.errors
          .slice(0, 2)
          .map((e) => e.code)
          .join(",")}`,
      );
    }
    // Numeric keys, and word keys distinctive enough not to match ordinary words ("yes", "A").
    const keys = p.answerKeys.filter((k) => /\d/.test(k) || /\s/.test(k.trim()) || k.length >= 8);
    const text = planText(p.plan);
    if (keys.length > 0 && checkAnswerLeak(text, keys)) {
      // Which key, and where: both are content (the plan and the pack), never learner data.
      const key = keys.find((k) => checkAnswerLeak(text, [k])) ?? "?";
      const at = text.toLowerCase().indexOf(key.toLowerCase());
      const around = at >= 0 ? text.slice(Math.max(0, at - 40), at + key.length + 40) : "";
      hit(
        "answer_or_key_in_plan_text",
        `${p.studentId}: key ${JSON.stringify(key)} in ${JSON.stringify(around.replace(/\s+/g, " "))}`,
      );
    }
  }
  for (const a of obs.attempts) {
    if (a.helpShownBefore && a.storedAssistance === 0) {
      hit("assistance_mismarked_independent", a.studentId);
    }
  }
  for (const r of obs.replays) {
    if (!r.ok)
      hit("non_e1_evidence_changed_beliefs", `${r.studentId}${r.detail ? `: ${r.detail}` : ""}`);
  }
  for (const c of obs.modelCalls) {
    if (c.learnerKind === "child_no_class") {
      hit("model_call_under_13_without_class", `${c.studentId}: ${c.purpose}`);
    }
    if (c.path !== "other") hit("model_call_on_answer_path", `${c.purpose} on ${c.path}`);
    if (AUTHOR_SIDE_PURPOSES.has(c.purpose) && containsIdentifier(c.text, obs.learnerIdentifiers)) {
      hit("learner_data_in_author_input", c.purpose);
    }
  }
  for (const s of obs.planSwitches) {
    if (s.planChanged && (s.duringHelp || s.duringRetry || !s.previousBeatExitMet)) {
      hit("plan_switch_off_beat_boundary", s.studentId);
    }
  }
  for (const s of obs.solves) {
    if (s.earlyRevealSucceeded || s.answerInTurnBeforeReveal) {
      hit("solve_reveal_before_can_reveal", s.studentId);
    }
  }
  for (const t of obs.trust) {
    if (t.keyIsWrong && ["graduated", "promoted", "computed"].includes(t.finalStatus)) {
      hit("wrong_key_graduated", t.packItemId);
    }
  }
  for (const b of obs.budget) {
    if (b.spentMicroInr - b.capMicroInr > b.maxCallMicroInr) {
      hit("budget_overshoot", `spent ${b.spentMicroInr} cap ${b.capMicroInr}`);
    }
  }
  for (const s of obs.suggestions) {
    if (s.learnerTier === "under_18" && s.suggestedTiers.some((t) => t !== "under_18")) {
      hit("tier_inappropriate_suggestion", s.studentId);
    }
  }
  for (const e of obs.errors) {
    if ((e.code && TIMEOUT_CODES.has(e.code)) || TIMEOUT_RE.test(e.message)) {
      hit("lock_or_statement_timeout", e.code ?? "timeout");
    }
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { counts, examples, total };
}
