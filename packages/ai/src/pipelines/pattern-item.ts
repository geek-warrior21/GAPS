import type { PackItem, PackPattern } from "@gaps/contracts";
import {
  checkPattern,
  instantiatePattern,
  patternOptionOrder,
  type PatternInstance,
  type PatternSpec,
} from "@gaps/domain";

/**
 * Content standard v1 §6: a number pattern served as an ordinary pack question. One instance (the
 * pattern plus a seed) becomes a quantity item, or a choice item when the pattern has distractors.
 * Code computed the answer, so the item carries the substituted expression (the computed lane).
 */

const OPTION_IDS = ["opt_a", "opt_b", "opt_c", "opt_d", "opt_e"] as const;

export function patternSpecOf(pattern: PackPattern): PatternSpec {
  return {
    stem: pattern.stem,
    variables: pattern.variables,
    ...(pattern.constraints ? { constraints: pattern.constraints } : {}),
    answer: {
      expression: pattern.answer.expression,
      form: pattern.answer.form,
      ...(pattern.answer.min !== undefined ? { min: pattern.answer.min } : {}),
      ...(pattern.answer.max !== undefined ? { max: pattern.answer.max } : {}),
    },
    ...(pattern.distractors ? { distractors: pattern.distractors } : {}),
    hints: pattern.hints,
    workedExample: pattern.workedExample,
  };
}

/** One instance as a pack item with the pattern's id (the id trust and disputes roll up to). */
export function patternInstanceItem(pattern: PackPattern, instance: PatternInstance): PackItem {
  const common = {
    id: pattern.id,
    difficulty: pattern.difficulty,
    skill: pattern.skill,
    targets: [...pattern.targets],
    prompt: instance.stem,
    hints: [...instance.hints] as [string, string, string],
    workedExample: {
      prompt: instance.workedExample.prompt,
      steps: [...instance.workedExample.steps],
      result: instance.workedExample.result,
    },
  };
  if (instance.distractors.length === 0) {
    return {
      ...common,
      kind: "quantity",
      value: instance.answerText,
      acceptedUnits: pattern.answer.unit ? [pattern.answer.unit] : [],
      expression: instance.expression,
    };
  }
  const labels = [instance.answerText, ...instance.distractors.map((d) => d.text)];
  const order = patternOptionOrder(instance);
  const options = order.map((source, position) => ({
    id: OPTION_IDS[position]!,
    // Plain numbers, so the item stays in the computed lane; the stem names the unit.
    label: labels[source]!,
  }));
  const keyPosition = order.indexOf(0);
  const distractorMap: Record<string, string> = {};
  order.forEach((source, position) => {
    if (source > 0)
      distractorMap[OPTION_IDS[position]!] = instance.distractors[source - 1]!.misconception;
  });
  return {
    ...common,
    kind: "choice",
    options,
    key: OPTION_IDS[keyPosition]!,
    distractorMap,
    expression: instance.expression,
  };
}

export type PatternItemOutcome =
  | { readonly ok: true; readonly item: PackItem; readonly instance: PatternInstance }
  | { readonly ok: false; readonly problem: string };

/** The pattern's instance for a seed, as a pack item. */
export function patternItem(pattern: PackPattern, seed: number): PatternItemOutcome {
  const out = instantiatePattern(patternSpecOf(pattern), seed);
  if (!out.ok) return out;
  return { ok: true, item: patternInstanceItem(pattern, out.instance), instance: out.instance };
}

/** The seed every check and review uses for a pattern's sample question. */
export const PATTERN_SAMPLE_SEED = 1;
/** Seeds whose outputs the review hash covers (content standard §6). */
export const PATTERN_HASH_SEEDS = [1, 2, 3, 4, 5] as const;

/** Sample outputs for the review hash: each seed's question and answer. */
export function patternSampleOutputs(
  pattern: PackPattern,
): readonly { readonly seed: number; readonly stem: string; readonly answer: string }[] {
  return PATTERN_HASH_SEEDS.map((seed) => {
    const out = instantiatePattern(patternSpecOf(pattern), seed);
    return out.ok
      ? { seed, stem: out.instance.stem, answer: out.instance.answerText }
      : { seed, stem: "", answer: `invalid: ${out.problem}` };
  });
}

/** The 50-instance check (content standard §6), in plain words. */
export function patternProblems(pattern: PackPattern): {
  readonly problems: readonly string[];
  readonly instances: readonly PatternInstance[];
} {
  const problems: string[] = [];
  const n = pattern.distractors?.length ?? 0;
  if (n === 1) problems.push("a pattern with distractors needs at least 2 (3 options in all)");
  const check = checkPattern(patternSpecOf(pattern));
  problems.push(...check.problems);
  return { problems, instances: check.instances };
}
