/**
 * Earned-trust rule numbers (INTELLIGENCE §A20.14, task E1; founder decision C1 = D).
 *
 * Every number the trust rules use lives here. Changing any of them changes the rule, so it must
 * bump TRUST_RULE_VERSION: `trust.test.ts` pins the fingerprint of these numbers to the version and
 * fails until both change together.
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

export type TrustRules = typeof TRUST_RULES;
