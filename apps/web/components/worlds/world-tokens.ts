import type { BeliefStatus } from "@gaps/contracts";

export interface CategoryToneStyles {
  readonly token: string;
  readonly tintBg: string;
  readonly iconBg: string;
  readonly border: string;
  readonly accentBorderTop: string;
  readonly text: string;
  readonly strokeCssVar: string;
  readonly tintCssVar: string;
}

const TONE_MAP: Readonly<Record<string, CategoryToneStyles>> = {
  primary: {
    token: "primary",
    tintBg: "bg-primary-soft",
    iconBg: "bg-sky",
    border: "border-sky-lip",
    accentBorderTop: "border-t-primary",
    text: "text-primary-deep",
    strokeCssVar: "var(--primary)",
    tintCssVar: "var(--sky)",
  },
  "primary-mid": {
    token: "primary-mid",
    tintBg: "bg-primary-soft",
    iconBg: "bg-primary-tint",
    border: "border-primary-light",
    accentBorderTop: "border-t-primary-mid",
    text: "text-primary-deep",
    strokeCssVar: "var(--primary-mid)",
    tintCssVar: "var(--primary-soft)",
  },
  green: {
    token: "green",
    tintBg: "bg-green-soft",
    iconBg: "bg-green-soft",
    border: "border-green-line",
    accentBorderTop: "border-t-green",
    text: "text-green-ink",
    strokeCssVar: "var(--green)",
    tintCssVar: "var(--green-soft)",
  },
  orange: {
    token: "orange",
    tintBg: "bg-orange-soft",
    iconBg: "bg-feedback-bg",
    border: "border-feedback-line",
    accentBorderTop: "border-t-orange",
    text: "text-orange-ink",
    strokeCssVar: "var(--orange)",
    tintCssVar: "var(--orange-soft)",
  },
  tangerine: {
    token: "tangerine",
    tintBg: "bg-tangerine-soft",
    iconBg: "bg-feedback-bg",
    border: "border-feedback-line",
    accentBorderTop: "border-t-tangerine",
    text: "text-orange-ink",
    strokeCssVar: "var(--tangerine)",
    tintCssVar: "var(--tangerine-soft)",
  },
  honey: {
    token: "honey",
    tintBg: "bg-honey-soft",
    iconBg: "bg-honey-soft",
    border: "border-honey-lip",
    accentBorderTop: "border-t-honey-deep",
    text: "text-honey-ink",
    strokeCssVar: "var(--honey-deep)",
    tintCssVar: "var(--honey-soft)",
  },
};

/** Maps a category colour token name to brand-safe CSS/Tailwind styles (never purple, never hex). */
export function resolveCategoryTone(colour?: string | null): CategoryToneStyles {
  if (!colour) return TONE_MAP.primary!;
  const normalized = colour.trim().toLowerCase();
  return TONE_MAP[normalized] ?? TONE_MAP.primary!;
}

/** Student-facing helper sentence for a focus skill's belief status (zero negative words). */
export function resolveWorldFocusSubtitle(input: {
  status?: BeliefStatus;
  reviewsDue?: number;
  quickCheckDoneAt?: string | null;
}): string {
  if ((input.reviewsDue ?? 0) > 0) {
    return "A quick check keeps what you learned fresh.";
  }
  switch (input.status) {
    case "needs_support":
      return "Let's work on this together, one step at a time.";
    case "developing":
      return "You're getting there. Keep going.";
    case "not_assessed":
      return input.quickCheckDoneAt
        ? "Let's see what you already know."
        : "Try a 3-minute quick check or jump right in.";
    default:
      return "Keep building on what you already know.";
  }
}

/** Deterministic unit ordering helper. */
export function sortByOrd<T extends { readonly ord: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.ord - b.ord);
}
