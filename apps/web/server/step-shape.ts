import { extractItemViewFromStep } from "./intel/runtime-helper";

/**
 * Readers over a session step, used by tests ported to the screen path (I7 rev 2 Part 0.6).
 * The legacy V0.1 step kinds are deleted (Part 1), so every reader accepts only a
 * `{ kind: "screen" }` step: anything else reads as "not present".
 */

type AnyStep = { readonly kind?: unknown } & Record<string, unknown>;

interface ScreenComponentLike {
  readonly c: string;
  readonly content?: unknown;
}

function asStep(step: unknown): AnyStep | null {
  return step && typeof step === "object" ? (step as AnyStep) : null;
}

function screenComponents(step: unknown): readonly ScreenComponentLike[] {
  const s = asStep(step);
  if (!s || s.kind !== "screen") return [];
  const screen = s.screen as { components?: readonly ScreenComponentLike[] } | undefined;
  return screen?.components ?? [];
}

function screenContent(step: unknown, componentId: string): Record<string, unknown> | undefined {
  const comp = screenComponents(step).find((c) => c.c === componentId);
  return comp?.content && typeof comp.content === "object"
    ? (comp.content as Record<string, unknown>)
    : undefined;
}

/** The step's context (learn, quest, boss, quick_check, …). */
export function stepContext(step: unknown): string | undefined {
  const s = asStep(step);
  if (s?.kind !== "screen") return undefined;
  return typeof s.context === "string" ? s.context : undefined;
}

/** True when the step presents an item to answer. */
export function stepHasItem(step: unknown): boolean {
  return extractItemViewFromStep(step) !== null;
}

/** Help components a screen offers. */
export function offeredHelp(step: unknown): readonly string[] {
  return screenComponents(step)
    .map((c) => c.c)
    .filter((c) => c === "hint.card" || c === "explain.card" || c === "worked_example.stepper");
}

/** True when the step is an end-of-session summary. */
export function isSummaryStep(step: unknown): boolean {
  return screenComponents(step).some((c) => c.c === "summary.card");
}

/** The summary note of a summary.card screen. */
export function summaryNote(step: unknown): string | undefined {
  const note = screenContent(step, "summary.card")?.note;
  return typeof note === "string" ? note : undefined;
}

/** True when the step is an explain.card screen. */
export function isExplanationStep(step: unknown): boolean {
  return screenComponents(step).some((c) => c.c === "explain.card");
}

/** The explanation's source (authored, ai, …) on an explain.card screen. */
export function explanationSource(step: unknown): string | undefined {
  const source = screenContent(step, "explain.card")?.source;
  return typeof source === "string" ? source : undefined;
}

/** The step sequence number of a screen step. */
export function stepSeqOf(step: unknown): number | undefined {
  const s = asStep(step);
  if (s?.kind !== "screen") return undefined;
  return typeof s.stepSeq === "number" ? s.stepSeq : undefined;
}

/** The content object of a screen component, if the step is a screen that renders it. */
export function componentContent(
  step: unknown,
  componentId: string,
): Record<string, unknown> | undefined {
  return screenContent(step, componentId);
}

/** True when a screen step renders the given component. */
export function rendersComponent(step: unknown, componentId: string): boolean {
  return screenComponents(step).some((c) => c.c === componentId);
}
