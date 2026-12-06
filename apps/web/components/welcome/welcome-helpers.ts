import type { CatalogSuggestionItem, LearnerLevel, SignupAgePolicy } from "@gaps/contracts";
import { WELCOME_AI_COPY } from "./welcome-ai-copy";
import { WELCOME_BASE_COPY } from "./welcome-copy";
import { WELCOME_TOPIC_COPY } from "./welcome-topic-copy";

export interface WelcomeAiStatus {
  readonly allowed: boolean;
  readonly denialReason?: string | null;
  readonly canOptIn: boolean;
  readonly catalogSearchOnly?: boolean;
  /** E3 follow-up: no AI-help opt-in for learners without a class who are, or may be, under 13. */
  readonly aiOptInHidden?: boolean;
  readonly consentMethod?: "school_paper" | "school_digital" | "self_online" | null;
  readonly dailyCallsLimit: number;
  readonly agePolicy: SignupAgePolicy;
  /** D-I3: true only when this learner may be offered AI lesson planning (ai-notice-v2). */
  readonly personalizationEligible?: boolean;
  readonly solveEnabled: boolean;
}

export interface WelcomeSuggestionItem {
  readonly id: string;
  readonly label: string;
  readonly topicText: string;
  readonly topicId: string;
  readonly subject: "maths" | "science";
  readonly lessonId: string | null;
  readonly available: boolean;
}

export interface WelcomeStudentStatus {
  readonly id: string;
  readonly displayName: string;
  readonly cohortId: string | null;
  readonly cohortName: string | null;
  readonly learnerLevel: LearnerLevel | null;
  readonly onboardedAt: string | null;
  readonly cohortGrade: number | null;
  readonly isMinor: boolean;
  /** E3.5: the voice band for this learner's own screens. */
  readonly audience?: "child" | "teen" | "adult";
  readonly ai: WelcomeAiStatus;
}

export interface WelcomePayload {
  readonly student: WelcomeStudentStatus;
  readonly suggestions: readonly CatalogSuggestionItem[];
  readonly level?: string;
  readonly aiAllowed?: boolean;
}

/** Profile's AI-help strings (the profile page shares WELCOME_COPY). */
const PROFILE_AI_COPY = {
  profileAiHeading: "AI help",
  profileAiClassManaged: "AI help for class accounts is managed by your school.",
  profileAiOnStatus: "AI help is on for your account.",
  profileAiOffStatus: "AI help is off right now.",
  profileAiPausedStatus: "Your AI permission is saved, though AI help is paused right now.",
  profileAiTurnOn: "Turn on AI help",
  profileAiTurnOff: "Turn off AI help",
  profileAiUnavailableUnder13:
    "Learners under 13 learn from lessons written by the Gaps team, so AI help stays off. Search the lessons to find a topic.",
  profileAiUnavailableMinor:
    "AI help isn't enabled for learners under 18 under this server's current age policy.",
  profileAiUnavailableOff:
    "AI help for individual accounts isn't enabled on this server right now.",
  profileAiUnavailablePaused: "AI help is temporarily paused right now.",
} as const;

/** All welcome and profile copy in one object, for the profile page and the copy tests. */
export const WELCOME_COPY = {
  ...WELCOME_BASE_COPY,
  ...WELCOME_TOPIC_COPY,
  ...WELCOME_AI_COPY,
  ...PROFILE_AI_COPY,
} as const;

export { pickInitialLevel } from "./welcome-level";
export { formatAiDailyLimitLine } from "./welcome-ai-copy";

export function describeProfileAiUnavailable(denialReason?: string | null): string {
  if (denialReason === "minor_policy") return WELCOME_COPY.profileAiUnavailableMinor;
  if (denialReason === "under_13") return WELCOME_COPY.profileAiUnavailableUnder13;
  if (denialReason === "kill_switch" || denialReason === "runtime_disabled") {
    return WELCOME_COPY.profileAiUnavailablePaused;
  }
  return WELCOME_COPY.profileAiUnavailableOff;
}
