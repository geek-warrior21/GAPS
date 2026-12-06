import {
  TRUST_RULES,
  trustRuleVersionFor,
  type GraduationThresholds,
  type TrustRules,
} from "@gaps/intelligence";

/**
 * The graduation thresholds (E1.3) are settings (D-I5): each one is an environment variable that
 * changes without a code change. Unset or empty means the default in TRUST_RULES (rule
 * trust-1.0). An invalid value stops the worker or server with a clear error rather than
 * graduating items under a rule nobody chose.
 */
export const GRADUATION_SETTINGS = {
  minAnswers: "TRUST_GRADUATION_MIN_ANSWERS",
  minDistinctLearners: "TRUST_GRADUATION_MIN_DISTINCT_LEARNERS",
  minDiscrimination: "TRUST_GRADUATION_MIN_DISCRIMINATION",
  minP: "TRUST_GRADUATION_MIN_P",
  maxP: "TRUST_GRADUATION_MAX_P",
} as const satisfies Record<keyof GraduationThresholds, string>;

type Kind = { readonly integer: boolean; readonly min: number; readonly max: number };

const KINDS: Record<keyof GraduationThresholds, Kind> = {
  minAnswers: { integer: true, min: 1, max: 100_000 },
  minDistinctLearners: { integer: true, min: 1, max: 100_000 },
  minDiscrimination: { integer: false, min: -1, max: 1 },
  minP: { integer: false, min: 0, max: 1 },
  maxP: { integer: false, min: 0, max: 1 },
};

function readThreshold(
  key: keyof GraduationThresholds,
  env: Record<string, string | undefined>,
): number {
  const name = GRADUATION_SETTINGS[key];
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return TRUST_RULES.graduation[key];
  const kind = KINDS[key];
  const value = Number(raw);
  const ok =
    /^-?\d+(\.\d+)?$/.test(raw) &&
    Number.isFinite(value) &&
    (!kind.integer || Number.isInteger(value)) &&
    value >= kind.min &&
    value <= kind.max;
  if (!ok) {
    throw new Error(
      `${name} must be ${kind.integer ? "a whole number" : "a number"} from ${kind.min} to ${kind.max}`,
    );
  }
  return value;
}

/** The trust rules in force: TRUST_RULES with the graduation thresholds read from settings. */
export function resolveTrustRules(
  env: Record<string, string | undefined> = process.env,
): TrustRules {
  const graduation: GraduationThresholds = {
    minAnswers: readThreshold("minAnswers", env),
    minDistinctLearners: readThreshold("minDistinctLearners", env),
    minDiscrimination: readThreshold("minDiscrimination", env),
    minP: readThreshold("minP", env),
    maxP: readThreshold("maxP", env),
  };
  if (graduation.minP >= graduation.maxP) {
    throw new Error(
      `${GRADUATION_SETTINGS.minP} must be below ${GRADUATION_SETTINGS.maxP} (p range)`,
    );
  }
  return { ...TRUST_RULES, graduation };
}

export interface TrustSettingsView {
  /** The graduation rule version in force, or null when a setting is invalid. */
  readonly ruleVersion: string | null;
  /** The validation error when a setting is invalid (the worker refuses to graduate then). */
  readonly invalid: string | null;
  readonly graduation: Array<{
    readonly key: keyof GraduationThresholds;
    readonly setting: string;
    readonly value: number | null;
    readonly defaultValue: number;
  }>;
}

/**
 * Session 10: the graduation thresholds and rule version for the Pilot Console, read-only. They
 * change only through the environment settings (a restart applies them), never in the console.
 */
export function describeTrustSettings(
  env: Record<string, string | undefined> = process.env,
): TrustSettingsView {
  const keys = Object.keys(GRADUATION_SETTINGS) as Array<keyof GraduationThresholds>;
  let rules: TrustRules | null = null;
  let invalid: string | null = null;
  try {
    rules = resolveTrustRules(env);
  } catch (err) {
    invalid = err instanceof Error ? err.message : String(err);
  }
  return {
    ruleVersion: rules ? trustRuleVersionFor(rules) : null,
    invalid,
    graduation: keys.map((key) => ({
      key,
      setting: GRADUATION_SETTINGS[key],
      value: rules ? rules.graduation[key] : null,
      defaultValue: TRUST_RULES.graduation[key],
    })),
  };
}
