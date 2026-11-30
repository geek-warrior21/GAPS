export const QUANTITY_VERIFIER_VERSION = "quantity-1.0" as const;

export interface QuantityAnswerSpec {
  readonly kind: "quantity";
  readonly value: string;
  readonly acceptedUnits: readonly string[];
  readonly interval?: { readonly min: string; readonly max: string };
}

export interface QuantityVerifyResult {
  readonly outcome: "correct" | "incorrect" | "unparseable";
  readonly verifierVersion: typeof QUANTITY_VERIFIER_VERSION;
}

/** Phase I2 scaffold; full quantity-1.0 verifier lands in Phase I6. */
export function verifyQuantity(_spec: QuantityAnswerSpec, _raw: string): QuantityVerifyResult {
  throw new Error("verifyQuantity (quantity-1.0) is scheduled for Phase I6");
}
