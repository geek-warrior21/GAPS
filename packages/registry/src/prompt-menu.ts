import type { PlannerMode } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "./types";

export interface PromptMenuOptions {
  readonly includeBeta?: boolean;
  readonly entries?: readonly RegisteredComponent<unknown>[];
}

function formatKnobs(knobs: Record<string, readonly (string | boolean)[]>): string {
  const entries = Object.entries(knobs);
  if (entries.length === 0) return "none";
  return entries.map(([key, vals]) => `${key}:${vals.join("|")}`).join(", ");
}

function formatTextLimits(textProps?: Record<string, { readonly maxWords: number }>): string {
  if (!textProps) return "none";
  const entries = Object.entries(textProps);
  if (entries.length === 0) return "none";
  return entries.map(([key, lim]) => `${key}<=${lim.maxWords}w`).join(", ");
}

function formatRefs(refs: readonly string[]): string {
  return refs.length === 0 ? "none" : refs.join(", ");
}

/**
 * Produces the compact text menu embedded in the C1/C2 planner prompt (§B5).
 * Includes id, one-line purpose, knobs + allowed values, text word limits, accepted refs,
 * and estSeconds. Keeps output compact (< 2,500 tokens for mode "learn").
 */
export function buildRegistryPromptMenu(
  mode: PlannerMode,
  entries: readonly RegisteredComponent<unknown>[],
  options: { readonly includeBeta?: boolean } = {},
): string {
  const includeBeta = options.includeBeta ?? false;
  const filtered = entries.filter((entry) => {
    const { spec } = entry;
    if (!spec.plannable) return false;
    if (!spec.modes.includes(mode)) return false;
    if (!includeBeta && spec.status === "beta") return false;
    return true;
  });

  const lines = filtered.map((entry) => {
    const { spec, purpose } = entry;
    const parts = [
      `- ${spec.id} (${spec.role}, ~${spec.estSeconds}s): ${purpose}`,
      `knobs[${formatKnobs(spec.knobs)}]`,
      `text[${formatTextLimits(spec.textProps)}]`,
      `refs[${formatRefs(spec.refs)}]`,
    ];
    return parts.join(" | ");
  });

  return lines.join("\n");
}

/** Conservative token count estimator for prompt-size budgeting (~1.35x word count, ~chars/3.5). */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  return Math.max(Math.ceil(words * 1.35), Math.ceil(trimmed.length / 3.5));
}
