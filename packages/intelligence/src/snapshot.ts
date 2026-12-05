import { toIstDateString, type Rng } from "@gaps/domain";
import {
  LearnerSnapshotSchema,
  type AttemptOutcome,
  type BeliefStatus,
  type ContentTier,
  type InterestId,
  INTEREST_IDS,
  type LearnerSnapshot,
  type MoveFamily,
  type PlannerMode,
  type PracticeStatus,
  type ReadingLevel,
  type Reliability,
  type SnapshotAgo,
  type SnapshotGradeBand,
  type Verifiability,
} from "@gaps/contracts/intel";

const VALID_INTERESTS = new Set<string>(INTEREST_IDS);
const SAFE_SCALAR_VALUE_RE = /^[A-Za-z0-9_./+\-<> =]{1,32}$/;

export interface SnapshotAttemptInput {
  readonly at: string | Date;
  readonly outcome: AttemptOutcome;
  readonly assistance: 0 | 1 | 2 | 3;
  readonly misconceptionId?: string | null;
  readonly templateId: string;
  readonly latencyMs: number;
  readonly parsedValue?: string | null;
}

export interface SnapshotInput {
  readonly gradeBand: SnapshotGradeBand | string | number;
  readonly locale?: string;
  readonly readingLevel?: ReadingLevel;
  /** E3.5: the voice band; defaults to the youngest (child). */
  readonly audience?: "child" | "teen" | "adult";
  readonly interests?: readonly string[];
  readonly reducedMotion?: boolean;
  readonly screenReader?: boolean;
  readonly session: {
    readonly mode: PlannerMode;
    readonly entry: "continue" | "start" | "review" | "explore" | "replan";
    readonly budgetSeconds: number;
    readonly replansLeft: number;
  };
  readonly focus: {
    readonly conceptId: string;
    readonly studentTitle: string;
    readonly verifiability: Verifiability;
    readonly belief: {
      readonly status: BeliefStatus;
      readonly estimate: number | null;
      readonly reliability: Reliability;
      readonly independentN: number;
    } | null;
    readonly practice: PracticeStatus | null;
    readonly activeMisconceptions: readonly {
      readonly id: string;
      readonly title: string;
      readonly inLast4: number;
    }[];
    readonly recentAttempts: readonly SnapshotAttemptInput[];
  };
  readonly prerequisites: readonly {
    readonly conceptId: string;
    readonly status: BeliefStatus;
    readonly reliability: Reliability;
  }[];
  readonly dueReviews: readonly {
    readonly conceptId: string;
    readonly kind: "warmup" | "retention" | "retry";
  }[];
  readonly pedagogyEvidence: readonly {
    readonly move: MoveFamily;
    readonly tried: number;
    readonly followedByIndependentCorrect: number;
  }[];
  readonly selfReport: {
    readonly picture?: number;
    readonly everyday?: number;
    readonly steps?: number;
    readonly example?: number;
    readonly hint?: number;
  };
  readonly cohortPrior: readonly {
    readonly move: MoveFamily;
    readonly successRate: number;
    readonly n: number;
  }[];
  readonly pace: {
    readonly typicalSessionMinutes: number;
    readonly hintRequestRate: "low" | "medium" | "high";
    readonly medianAttemptLatencyMs?: number | null;
  };
  readonly content: {
    readonly templates?: readonly {
      readonly id: string;
      readonly difficulty: readonly (1 | 2 | 3)[];
      readonly input:
        | "number"
        | "fraction"
        | "mixed"
        | "decimal"
        | "comparison"
        | "choice"
        | "multi_select"
        | "order"
        | "match"
        | "cloze"
        | "quantity";
      readonly tier: ContentTier;
      readonly visual:
        | "fraction_bar"
        | "number_line"
        | "area_model"
        | "table"
        | "bar_chart"
        | "timeline"
        | "flow"
        | "media"
        | null;
    }[];
    readonly packSummary?: {
      readonly countsByDifficulty: {
        readonly "1": number;
        readonly "2": number;
        readonly "3": number;
      };
      readonly countsByKind: Readonly<Record<string, number>>;
      readonly visualTypes: readonly (
        | "fraction_bar"
        | "number_line"
        | "area_model"
        | "table"
        | "bar_chart"
        | "timeline"
        | "flow"
        | "media"
      )[];
    };
    readonly explanationRoutes: readonly ("picture" | "everyday" | "steps")[];
    readonly misconceptionRecords: readonly (
      string | { readonly id: string; readonly title: string }
    )[];
    readonly aiRephraseAllowed: boolean;
  };
}

export interface BuildSnapshotOptions {
  readonly now: Date | string;
  readonly rng: Rng;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export function bucketAgo(attemptAt: Date | string, now: Date | string): SnapshotAgo {
  const attemptDate = toDate(attemptAt);
  const nowDate = toDate(now);
  if (toIstDateString(attemptDate.toISOString()) === toIstDateString(nowDate.toISOString())) {
    return "today";
  }
  const diffDays = Math.floor((nowDate.getTime() - attemptDate.getTime()) / DAY_MS);
  if (diffDays <= 1) return "1d";
  if (diffDays <= 6) return "2-6d";
  if (diffDays <= 28) return "1-4w";
  return "older";
}

export function bucketSeconds(latencyMs: number): "<30" | "30-60" | "60+" {
  const clamped = Math.max(0, latencyMs);
  if (clamped < 30_000) return "<30";
  if (clamped <= 60_000) return "30-60";
  return "60+";
}

export function bandEstimate(estimate: number | null): "low" | "mid" | "high" | null {
  if (estimate === null || !Number.isFinite(estimate)) return null;
  if (estimate < 0.4) return "low";
  if (estimate > 0.7) return "high";
  return "mid";
}

export function normalizeSnapshotReliability(raw: string | null | undefined): Reliability {
  if (raw === "supported" || raw === "medium" || raw === "high") return "supported";
  if (raw === "conflicting") return "conflicting";
  if (raw === "stale") return "stale";
  return "missing";
}

function normalizeGradeBand(raw: SnapshotGradeBand | string | number): SnapshotGradeBand {
  if (raw === "college" || raw === "other") return raw;
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw), 10);
  if (Number.isInteger(n) && n >= 6 && n <= 12) return n;
  return "other";
}

function generateRequestRef(rng: Rng): string {
  const hex = Math.floor(rng.next() * 0xffffffff)
    .toString(16)
    .padStart(8, "0");
  return `req_${hex}`;
}

/**
 * Pure allowlist snapshot builder (§A7). Ignores any non-allowlisted properties,
 * buckets all continuous/time fields, and generates a pseudonymous request ref.
 */
export function buildSnapshot(input: SnapshotInput, opts: BuildSnapshotOptions): LearnerSnapshot {
  const interests: InterestId[] = [];
  for (const candidate of input.interests ?? []) {
    if (VALID_INTERESTS.has(candidate) && !interests.includes(candidate as InterestId)) {
      interests.push(candidate as InterestId);
      if (interests.length === 3) break;
    }
  }

  const checkedAttempts = input.focus.recentAttempts
    .filter((a) => a.outcome === "correct" || a.outcome === "incorrect")
    .slice(-8)
    .map((a) => {
      const includeParsed =
        input.focus.verifiability === "exact" &&
        typeof a.parsedValue === "string" &&
        SAFE_SCALAR_VALUE_RE.test(a.parsedValue);
      return {
        ago: bucketAgo(a.at, opts.now),
        outcome: a.outcome,
        assistance: a.assistance,
        misconceptionId: a.misconceptionId ?? null,
        templateId: a.templateId,
        secondsBand: bucketSeconds(a.latencyMs),
        ...(includeParsed && a.parsedValue ? { parsedValue: a.parsedValue } : {}),
      };
    });

  const helpedMost: {
    picture?: number;
    everyday?: number;
    steps?: number;
    example?: number;
    hint?: number;
  } = {};
  if (input.selfReport.picture !== undefined)
    helpedMost.picture = Math.max(0, Math.trunc(input.selfReport.picture));
  if (input.selfReport.everyday !== undefined)
    helpedMost.everyday = Math.max(0, Math.trunc(input.selfReport.everyday));
  if (input.selfReport.steps !== undefined)
    helpedMost.steps = Math.max(0, Math.trunc(input.selfReport.steps));
  if (input.selfReport.example !== undefined)
    helpedMost.example = Math.max(0, Math.trunc(input.selfReport.example));
  if (input.selfReport.hint !== undefined)
    helpedMost.hint = Math.max(0, Math.trunc(input.selfReport.hint));

  const snapshotPayload = {
    schema: "gaps.snapshot/1" as const,
    ref: generateRequestRef(opts.rng),
    gradeBand: normalizeGradeBand(input.gradeBand),
    locale: input.locale ?? "en-IN",
    readingLevel: input.readingLevel ?? "standard",
    audience: input.audience === "teen" || input.audience === "adult" ? input.audience : "child",
    interests,
    accessibility: {
      reducedMotion: Boolean(input.reducedMotion),
      screenReader: Boolean(input.screenReader),
    },
    session: {
      mode: input.session.mode,
      entry: input.session.entry,
      budgetSeconds: Math.min(3600, Math.max(60, Math.trunc(input.session.budgetSeconds))),
      replansLeft: Math.min(2, Math.max(0, Math.trunc(input.session.replansLeft))),
    },
    focus: {
      conceptId: input.focus.conceptId,
      studentTitle: input.focus.studentTitle,
      verifiability: input.focus.verifiability,
      belief: input.focus.belief
        ? {
            status: input.focus.belief.status,
            estimateBand: bandEstimate(input.focus.belief.estimate),
            reliability: input.focus.belief.reliability,
            independentN: Math.max(0, Math.trunc(input.focus.belief.independentN)),
          }
        : null,
      practice: input.focus.practice,
      activeMisconceptions: input.focus.activeMisconceptions.map((m) => ({
        id: m.id,
        title: m.title,
        inLast4: Math.min(4, Math.max(0, Math.trunc(m.inLast4))),
      })),
      recentAttempts: checkedAttempts,
    },
    prerequisites: input.prerequisites.map((p) => ({
      conceptId: p.conceptId,
      status: p.status,
      reliability: p.reliability,
    })),
    dueReviews: input.dueReviews.map((d) => ({
      conceptId: d.conceptId,
      kind: d.kind,
    })),
    pedagogyEvidence: input.pedagogyEvidence.map((pe) => ({
      move: pe.move,
      tried: Math.max(0, Math.trunc(pe.tried)),
      followedByIndependentCorrect: Math.max(0, Math.trunc(pe.followedByIndependentCorrect)),
    })),
    selfReport: { helpedMost },
    cohortPrior: input.cohortPrior.map((cp) => ({
      move: cp.move,
      successRate: Math.min(1, Math.max(0, cp.successRate)),
      n: Math.max(1, Math.trunc(cp.n)),
    })),
    pace: {
      secondsPerItemBand:
        input.pace.medianAttemptLatencyMs !== undefined &&
        input.pace.medianAttemptLatencyMs !== null
          ? bucketSeconds(input.pace.medianAttemptLatencyMs)
          : null,
      hintRequestRate: input.pace.hintRequestRate,
      typicalSessionMinutes: Math.max(0, Math.trunc(input.pace.typicalSessionMinutes)),
    },
    content: {
      ...(input.content.templates
        ? {
            templates: input.content.templates.map((t) => ({
              id: t.id,
              difficulty: [...t.difficulty],
              input: t.input,
              tier: t.tier,
              visual: t.visual,
            })),
          }
        : {}),
      ...(input.content.packSummary
        ? {
            packSummary: {
              countsByDifficulty: { ...input.content.packSummary.countsByDifficulty },
              countsByKind: { ...input.content.packSummary.countsByKind },
              visualTypes: [...input.content.packSummary.visualTypes],
            },
          }
        : {}),
      explanationRoutes: [...input.content.explanationRoutes],
      misconceptionRecords: input.content.misconceptionRecords.map((m) =>
        typeof m === "string" ? m : { id: m.id, title: m.title },
      ),
      aiRephraseAllowed: Boolean(input.content.aiRephraseAllowed),
    },
  };

  return LearnerSnapshotSchema.parse(snapshotPayload);
}
