import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";

/** A domain-neutral example payload used in tests and /console/components. */
export interface RegistryFixture<P = Record<string, unknown>> {
  readonly id: string;
  readonly label: string;
  readonly note?: string;
  readonly props: P;
  readonly content?: unknown;
}

export interface RegisteredComponent<P = Record<string, unknown>> {
  readonly spec: ComponentSpec<P>;
  readonly purpose: string;
  readonly fixtures: readonly RegistryFixture<P>[];
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/** Validates a non-empty plan-written string bounded by word count. */
export function wordBoundedString(maxWords: number): z.ZodString {
  return z
    .string()
    .trim()
    .min(1)
    .refine((val) => countWords(val) <= maxWords, {
      message: `Expected at most ${maxWords} words`,
    });
}
