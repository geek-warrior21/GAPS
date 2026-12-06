/**
 * Earned-trust rule numbers (INTELLIGENCE §A20.14, task E1; founder decision C1 = D).
 *
 * Every number the trust rules use lives here. Changing any of them changes the rule, so it must
 * bump TRUST_RULE_VERSION: `trust.test.ts` pins the fingerprint of these numbers to the version and
 * fails until both change together.
 *
 * The graduation thresholds are also settings (D-I5): these are their defaults, and
 * apps/web/server/intel/trust-settings.ts reads TRUST_GRADUATION_* over them. A changed threshold
 * is recorded in the rule version (`trustRuleVersionFor`).
 */
export const TRUST_RULE_VERSION = "trust-1.0" as const;

export const TRUST_RULES = {
  /** Graduation (E1.3): every condition must hold. */
  graduation: {
    minAnswers: 30,
    minDistinctLearners: 15,
    minDiscrimination: 0.2,
    minP: 0.15,
    maxP: 0.97,
  },
  /** Rest-score: share correct on the other items of the same concept. */
  restScore: {
    minOtherItems: 3,
  },
  /** Suspected wrong key: among the top third of learners by rest-score. */
  wrongKey: {
    topFraction: 1 / 3,
    minTopGroup: 3,
    shareThreshold: 0.4,
  },
  /** Automatic pulls (E1.4). */
  pulls: {
    wrongKeyMinAnswers: 10,
    nonDiscriminatingMinAnswers: 30,
    nonDiscriminatingMaxDiscrimination: 0,
  },
  /** When the statistics run: nightly, and after this many new qualifying answers on an item. */
  evaluation: {
    everyNewQualifyingAnswers: 10,
  },
  /** Disputes that trigger the automatic re-check (E1.4). */
  disputes: {
    distinctLearners: 2,
    teacherOrStaffReports: 1,
  },
} as const;

type Widen<T> = { readonly [K in keyof T]: T[K] extends number ? number : Widen<T[K]> };

/** The rule numbers, with any graduation threshold set to another value. */
export type TrustRules = Widen<typeof TRUST_RULES>;

/** The graduation thresholds (E1.3), each one setting. */
export type GraduationThresholds = TrustRules["graduation"];

/**
 * The rule version to record for these rules: TRUST_RULE_VERSION when the graduation thresholds
 * are the defaults, else the version plus the thresholds used, e.g.
 * "trust-1.0+grad:n40,l15,d0.2,p0.15-0.97".
 */
export function trustRuleVersionFor(rules: TrustRules): string {
  const g = rules.graduation;
  const d = TRUST_RULES.graduation;
  if (
    g.minAnswers === d.minAnswers &&
    g.minDistinctLearners === d.minDistinctLearners &&
    g.minDiscrimination === d.minDiscrimination &&
    g.minP === d.minP &&
    g.maxP === d.maxP
  ) {
    return TRUST_RULE_VERSION;
  }
  return `${TRUST_RULE_VERSION}+grad:n${g.minAnswers},l${g.minDistinctLearners},d${g.minDiscrimination},p${g.minP}-${g.maxP}`;
}
