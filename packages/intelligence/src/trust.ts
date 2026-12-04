import { TRUST_RULE_VERSION, TRUST_RULES, type TrustRules } from "./trust-config";

/**
 * Earned trust for AI-made items (INTELLIGENCE §A20.14, task E1). Pure: no I/O, no clock.
 *
 * - `evidenceGradeForPackItem` is the one rule for an AI-made item's evidence grade (I21).
 * - `trustSourceFor` names where an E1 attempt's trust came from (teacher timeline, E1.5).
 * - `computeItemTrustStats` turns qualifying answers into the statistics behind every decision.
 * - `graduationBlockers` and `automaticPull` apply the rule version to those statistics.
 *
 * Statistics use ordinary floating point: they decide trust, they never grade an answer
 * (grading stays exact, AGENTS.md #2).
 */

export const TRUST_STATUSES = [
  "practice",
  "computed",
  "graduated",
  "promoted",
  "quarantined",
  "retired",
] as const;
export type TrustStatus = (typeof TRUST_STATUSES)[number];

/** Statuses whose attempts are E1 for every learner. */
export const E1_TRUST_STATUSES: ReadonlySet<TrustStatus> = new Set([
  "computed",
  "graduated",
  "promoted",
]);

export function isTrustStatus(value: unknown): value is TrustStatus {
  return typeof value === "string" && (TRUST_STATUSES as readonly string[]).includes(value);
}

/**
 * I21: an AI-made item produces E1 only through the computed lane, graduation, staff promotion
 * or the learner's class approval. A quarantined or retired item never produces E1, whatever any
 * class approved.
 */
export function evidenceGradeForPackItem(params: {
  readonly trustStatus: TrustStatus;
  readonly classApproved: boolean;
}): "E1" | "E2" {
  if (E1_TRUST_STATUSES.has(params.trustStatus)) return "E1";
  if (params.classApproved && params.trustStatus === "practice") return "E1";
  return "E2";
}

/** Where an E1 attempt on an AI-made item got its trust (teacher timeline, E1.5). */
export type TrustSource = "computed" | "graduated" | "promoted" | "class_approved";

export function trustSourceFor(params: {
  readonly trustStatus: TrustStatus;
  readonly classApproved: boolean;
}): TrustSource | null {
  if (params.trustStatus === "computed") return "computed";
  if (params.trustStatus === "graduated") return "graduated";
  if (params.trustStatus === "promoted") return "promoted";
  if (params.classApproved && params.trustStatus === "practice") return "class_approved";
  return null;
}

/** One learner's qualifying answer on the item being judged (independent, first try, first). */
export interface TrustAnswer {
  readonly learnerId: string;
  readonly correct: boolean;
  /** A normalised form of what the learner answered, so equal answers compare equal. */
  readonly response: string;
}

/** One learner's qualifying answers on the other items of the same concept. */
export interface RestScore {
  readonly learnerId: string;
  readonly correct: number;
  readonly total: number;
}

export interface WrongKeyDetail {
  readonly topGroupSize: number;
  readonly keyCount: number;
  readonly topWrongCount: number;
}

export interface ItemTrustStats {
  readonly ruleVersion: typeof TRUST_RULE_VERSION;
  readonly n: number;
  readonly distinctLearners: number;
  /** Share correct; null with no answers. */
  readonly p: number | null;
  /** Point-biserial correlation with rest-score; null when it cannot be computed. */
  readonly discrimination: number | null;
  /** Learners with at least `minOtherItems` other answered items (the discrimination sample). */
  readonly discriminationN: number;
  readonly suspectedWrongKey: boolean;
  readonly wrongKey: WrongKeyDetail | null;
}

function round4(x: number): number {
  return Math.round(x * 10_000) / 10_000;
}

/**
 * Statistics for one item. `answers` must hold at most one answer per learner (their first
 * qualifying answer); duplicates after the first are ignored so the rule stays one per learner.
 */
export function computeItemTrustStats(
  answers: readonly TrustAnswer[],
  restScores: readonly RestScore[],
  rules: TrustRules = TRUST_RULES,
): ItemTrustStats {
  const seen = new Set<string>();
  const firsts: TrustAnswer[] = [];
  for (const a of answers) {
    if (seen.has(a.learnerId)) continue;
    seen.add(a.learnerId);
    firsts.push(a);
  }

  const n = firsts.length;
  const correctN = firsts.filter((a) => a.correct).length;
  const p = n === 0 ? null : correctN / n;

  const restByLearner = new Map(restScores.map((r) => [r.learnerId, r]));
  const sample = firsts
    .map((a) => ({ answer: a, rest: restByLearner.get(a.learnerId) }))
    .filter(
      (x): x is { answer: TrustAnswer; rest: RestScore } =>
        x.rest !== undefined && x.rest.total >= rules.restScore.minOtherItems,
    )
    .map((x) => ({ answer: x.answer, share: x.rest.correct / x.rest.total }));

  const discrimination = pointBiserial(
    sample.map((s) => (s.answer.correct ? 1 : 0)),
    sample.map((s) => s.share),
  );

  const wrongKey = wrongKeyDetail(sample, rules);
  const suspectedWrongKey =
    wrongKey !== null &&
    (wrongKey.topWrongCount > wrongKey.keyCount ||
      wrongKey.topWrongCount >= rules.wrongKey.shareThreshold * wrongKey.topGroupSize);

  return {
    ruleVersion: TRUST_RULE_VERSION,
    n,
    distinctLearners: seen.size,
    p: p === null ? null : round4(p),
    discrimination: discrimination === null ? null : round4(discrimination),
    discriminationN: sample.length,
    suspectedWrongKey,
    wrongKey,
  };
}

/** Point-biserial correlation of a 0/1 variable with a continuous one; null if undefined. */
export function pointBiserial(x: readonly number[], y: readonly number[]): number | null {
  const m = x.length;
  if (m < 2 || y.length !== m) return null;
  const ones = x.filter((v) => v === 1).length;
  const zeros = m - ones;
  if (ones === 0 || zeros === 0) return null;
  let sum = 0;
  for (const v of y) sum += v;
  const mean = sum / m;
  let sq = 0;
  for (const v of y) sq += (v - mean) ** 2;
  const sd = Math.sqrt(sq / m);
  if (sd === 0) return null;
  let sum1 = 0;
  let sum0 = 0;
  for (let i = 0; i < m; i += 1) {
    if (x[i] === 1) sum1 += y[i]!;
    else sum0 += y[i]!;
  }
  const mean1 = sum1 / ones;
  const mean0 = sum0 / zeros;
  const pShare = ones / m;
  return ((mean1 - mean0) / sd) * Math.sqrt(pShare * (1 - pShare));
}

function wrongKeyDetail(
  sample: readonly { readonly answer: TrustAnswer; readonly share: number }[],
  rules: TrustRules,
): WrongKeyDetail | null {
  const groupSize = Math.ceil(sample.length * rules.wrongKey.topFraction);
  if (groupSize < rules.wrongKey.minTopGroup) return null;
  // Highest rest-score first; ties broken by learner id so the result never depends on order.
  const ranked = [...sample].sort(
    (a, b) =>
      b.share - a.share ||
      (a.answer.learnerId < b.answer.learnerId
        ? -1
        : a.answer.learnerId > b.answer.learnerId
          ? 1
          : 0),
  );
  const top = ranked.slice(0, groupSize);
  let keyCount = 0;
  const wrongCounts = new Map<string, number>();
  for (const { answer } of top) {
    if (answer.correct) keyCount += 1;
    else wrongCounts.set(answer.response, (wrongCounts.get(answer.response) ?? 0) + 1);
  }
  let topWrongCount = 0;
  for (const c of wrongCounts.values()) topWrongCount = Math.max(topWrongCount, c);
  return { topGroupSize: groupSize, keyCount, topWrongCount };
}

export type GraduationBlocker =
  | "too_few_answers"
  | "too_few_learners"
  | "discrimination_unknown"
  | "discrimination_low"
  | "too_hard"
  | "too_easy"
  | "suspected_wrong_key"
  | "upheld_dispute";

/**
 * Rule trust-1.0 (E1.3), everything except the model re-check, which the job runs last:
 * an empty list means the item may graduate once one fresh blind re-check agrees with its key.
 */
export function graduationBlockers(
  stats: ItemTrustStats,
  context: { readonly upheldDispute: boolean },
  rules: TrustRules = TRUST_RULES,
): GraduationBlocker[] {
  const g = rules.graduation;
  const out: GraduationBlocker[] = [];
  if (stats.n < g.minAnswers) out.push("too_few_answers");
  if (stats.distinctLearners < g.minDistinctLearners) out.push("too_few_learners");
  if (stats.discrimination === null) out.push("discrimination_unknown");
  else if (stats.discrimination < g.minDiscrimination) out.push("discrimination_low");
  if (stats.p !== null && stats.p < g.minP) out.push("too_hard");
  if (stats.p !== null && stats.p > g.maxP) out.push("too_easy");
  if (stats.suspectedWrongKey) out.push("suspected_wrong_key");
  if (context.upheldDispute) out.push("upheld_dispute");
  return out;
}

export type AutomaticPull =
  | { readonly reason: "suspected_wrong_key"; readonly recheck: true }
  | { readonly reason: "non_discriminating"; readonly recheck: false };

/** E1.4 pulls without a human; null when the item stays in service. */
export function automaticPull(
  stats: ItemTrustStats,
  rules: TrustRules = TRUST_RULES,
): AutomaticPull | null {
  if (stats.suspectedWrongKey && stats.n >= rules.pulls.wrongKeyMinAnswers) {
    return { reason: "suspected_wrong_key", recheck: true };
  }
  if (
    stats.n >= rules.pulls.nonDiscriminatingMinAnswers &&
    stats.discrimination !== null &&
    stats.discrimination <= rules.pulls.nonDiscriminatingMaxDiscrimination
  ) {
    return { reason: "non_discriminating", recheck: false };
  }
  return null;
}

/**
 * Debounce for the per-item evaluation (E1.3): true when a new qualifying answer brings the count
 * to a multiple of `everyNewQualifyingAnswers` (10, 20, 30, ...).
 */
export function isEvaluationPoint(
  qualifyingCount: number,
  rules: TrustRules = TRUST_RULES,
): boolean {
  const every = rules.evaluation.everyNewQualifyingAnswers;
  return qualifyingCount > 0 && qualifyingCount % every === 0;
}

/** Disputes that trigger the automatic re-check (E1.4). */
export function disputesTriggerRecheck(
  params: { readonly distinctLearners: number; readonly teacherOrStaffReports: number },
  rules: TrustRules = TRUST_RULES,
): boolean {
  return (
    params.distinctLearners >= rules.disputes.distinctLearners ||
    params.teacherOrStaffReports >= rules.disputes.teacherOrStaffReports
  );
}
