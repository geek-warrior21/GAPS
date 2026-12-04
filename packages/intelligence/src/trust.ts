/**
 * Earned trust for AI-made items (INTELLIGENCE §A20.14, task E1). Pure: no I/O, no clock.
 *
 * - `evidenceGradeForPackItem` is the one rule for an AI-made item's evidence grade (I21).
 * - `trustSourceFor` names where an E1 attempt's trust came from (teacher timeline, E1.5).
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
