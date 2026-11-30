export const KEYED_VERIFIER_VERSION = "keyed-1.0" as const;

export type KeyedAnswerSpec =
  | {
      readonly kind: "choice";
      readonly key: string;
      readonly distractorMap?: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: "multi_select";
      readonly key: readonly string[];
      readonly distractorMap?: Readonly<Record<string, string>>;
    }
  | { readonly kind: "order"; readonly key: readonly string[] }
  | { readonly kind: "match"; readonly key: Readonly<Record<string, string>> }
  | { readonly kind: "cloze"; readonly blanks: readonly (readonly string[])[] };

export interface KeyedVerifyResult {
  readonly outcome: "correct" | "incorrect" | "unparseable";
  readonly misconceptionId?: string;
  readonly verifierVersion: typeof KEYED_VERIFIER_VERSION;
}

/** Phase I2 scaffold; full keyed-1.0 verifier lands in Phase I6. */
export function verifyKeyed(_spec: KeyedAnswerSpec, _raw: unknown): KeyedVerifyResult {
  throw new Error("verifyKeyed (keyed-1.0) is scheduled for Phase I6");
}
