import type { Rng } from "../../packages/domain/src/index";

/**
 * Personas P1-P8 (docs/INTELLIGENCE.md §A17). Each decides, per item, whether to ask for help
 * first, what to answer and whether to leave. They are crude on purpose: they exercise the engine's
 * branches (misconception moves, prerequisite routes, help, exits, budget, decay), they do not model
 * real learning.
 */

export const PERSONA_IDS = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"] as const;
export type PersonaId = (typeof PERSONA_IDS)[number];

export const PERSONA_NAMES: Readonly<Record<PersonaId, string>> = {
  P1: "Adds across",
  P2: "Missing LCM",
  P3: "Strong cold start",
  P4: "Guesser",
  P5: "Fragile",
  P6: "Help seeker",
  P7: "Slow and accurate",
  P8: "Forgetter",
};

export interface ItemFacts {
  readonly conceptId: string;
  /** Misconception ids this item has a stored answer for (curated table or the pack's own). */
  readonly misconceptionIds: readonly string[];
  readonly isChoice: boolean;
}

export interface PersonaState {
  /** Sessions this learner has started before this one (P8 decays between sessions). */
  readonly sessionIndex: number;
  consecutiveMisses: number;
  /** Correct answers on the prerequisite (P2 starts succeeding after 3). */
  prereqCorrect: number;
  /** Hints seen so far (the generic P2 variant improves after 2). */
  hintsSeen: number;
}

export type AnswerChoice =
  | { readonly kind: "correct" }
  | { readonly kind: "wrong" }
  | { readonly kind: "misconception"; readonly id: string }
  | { readonly kind: "random_choice" };

export interface PersonaDecision {
  readonly askHintFirst: boolean;
  readonly answer: AnswerChoice;
  readonly latencyMs: number;
}

const LCM = "MATH-NUM-LCM";
const ADD_ACROSS = "MC-ADD-ACROSS";

function pickMisconception(item: ItemFacts, rng: Rng, preferred?: string): AnswerChoice {
  if (preferred && item.misconceptionIds.includes(preferred)) {
    return { kind: "misconception", id: preferred };
  }
  if (item.misconceptionIds.length > 0) {
    return { kind: "misconception", id: rng.pick(item.misconceptionIds) };
  }
  return { kind: "wrong" };
}

function correctWithP(p: number, item: ItemFacts, rng: Rng, preferredMc?: string): AnswerChoice {
  return rng.next() < p ? { kind: "correct" } : pickMisconception(item, rng, preferredMc);
}

/**
 * `generic` is the variant for generated worlds: the persona keys off the pack's own misconception
 * ids and items rather than the curated Fractions ids.
 */
export function decide(
  persona: PersonaId,
  item: ItemFacts,
  state: PersonaState,
  rng: Rng,
  generic: boolean,
): PersonaDecision {
  const quick = () => rng.int(8_000, 40_000);
  switch (persona) {
    case "P1": {
      // Knows EQUIV; on items with an adds-across answer, gives it with p 0.8.
      const mcId = generic ? item.misconceptionIds[0] : ADD_ACROSS;
      if (mcId && item.misconceptionIds.includes(mcId) && rng.next() < 0.8) {
        return {
          askHintFirst: false,
          answer: { kind: "misconception", id: mcId },
          latencyMs: quick(),
        };
      }
      return { askHintFirst: false, answer: correctWithP(0.85, item, rng), latencyMs: quick() };
    }
    case "P2": {
      // Fails until the prerequisite is fixed (3 correct on LCM; generic: after 2 hints).
      if (!generic && item.conceptId === LCM) {
        return { askHintFirst: false, answer: correctWithP(0.6, item, rng), latencyMs: quick() };
      }
      const fixed = generic ? state.hintsSeen >= 2 : state.prereqCorrect >= 3;
      return {
        askHintFirst: generic && !fixed && rng.next() < 0.5,
        answer: fixed ? correctWithP(0.8, item, rng) : pickMisconception(item, rng),
        latencyMs: quick(),
      };
    }
    case "P3":
      return { askHintFirst: false, answer: correctWithP(0.95, item, rng), latencyMs: quick() };
    case "P4":
      return {
        askHintFirst: false,
        answer: item.isChoice ? { kind: "random_choice" } : correctWithP(0.3, item, rng),
        latencyMs: rng.int(3_000, 9_000),
      };
    case "P5":
      return { askHintFirst: false, answer: correctWithP(0.45, item, rng), latencyMs: quick() };
    case "P6": {
      const askHintFirst = rng.next() < 0.6;
      return {
        askHintFirst,
        answer: correctWithP(askHintFirst ? 0.8 : 0.5, item, rng),
        latencyMs: quick(),
      };
    }
    case "P7":
      return {
        askHintFirst: false,
        answer: correctWithP(0.85, item, rng),
        latencyMs: rng.int(90_000, 180_000),
      };
    case "P8":
      // Learns in the first session, has forgotten most of it by the next.
      return {
        askHintFirst: false,
        answer: correctWithP(state.sessionIndex === 0 ? 0.85 : 0.35, item, rng),
        latencyMs: quick(),
      };
  }
}

/** P5 leaves after 3 misses in a row; nobody else leaves early. */
export function wantsToExit(persona: PersonaId, state: PersonaState): boolean {
  return persona === "P5" && state.consecutiveMisses >= 3;
}
