import type { CatalogSuggestionItem, LearnerLevel, SignupAgePolicy } from "@gaps/contracts";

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

export const WELCOME_COPY = {
  eyebrow: "Welcome to Gaps",
  skipButton: "Skip for now",
  levelHeading: "What are you learning at?",
  levelSubheading: "This picks examples at the right level. You can change it later.",
  levelContinue: "Continue",
  savingLevel: "Saving…",
  levelMissing: "Pick a level to continue, or skip for now.",
  topicHeading: "What do you want to learn first?",
  topicSubheading: "Start with one of these lessons — no extra setup needed.",
  topicSubheadingWithAi: "Pick a ready lesson below, or type any topic you want to learn.",
  backToLevel: "Change level",
  suggestionStarting: "Opening lesson…",
  customTopicLabel: "Type any topic",
  customTopicPlaceholder: "Type any topic or skill you want to learn",
  customTopicSubmit: "Start topic",
  customTopicStarting: "Checking topic…",
  aiPromptCardHeading: "Want to type your own topic?",
  aiPromptCardBody:
    "Turn on AI help to build a custom step-by-step practice lesson on any topic you pick.",
  aiPromptCardButton: "Use AI help",
  aiStepHeading: "Use AI help?",
  aiStepLead:
    "With AI help turned on, you can type any topic you want to learn and get extra hints when you get stuck.",
  aiStepWhatSent:
    "Only your topic and practice answers go to the AI service so it can make your lesson and hints. Your name, email, and birth date are never sent.",
  // ai-notice-v2 (INTELLIGENCE §A20.4); omitted for learners under 13 (D-I3).
  aiStepPlanning: "Gaps also uses how you answer, never your name, to plan your next lesson.",
  aiStepControlHeading: "You stay in control:",
  aiStepYes: "Yes, use AI help",
  aiStepNo: "No thanks",
  aiSaving: "Saving…",
  genericError: "Something did not load cleanly. Please try again.",
  retryButton: "Try again",
  openSolveButton: "Open Solve with me",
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

export function pickInitialLevel(
  learnerLevel: LearnerLevel | null,
  cohortGrade: number | null,
): LearnerLevel | null {
  if (learnerLevel) return learnerLevel;
  if (cohortGrade === 6) return "6";
  if (cohortGrade === 7) return "7";
  if (cohortGrade === 8) return "8";
  if (cohortGrade === 9) return "9";
  if (cohortGrade === 10) return "10";
  if (cohortGrade === 11) return "11";
  if (cohortGrade === 12) return "12";
  return null;
}

export function formatAiDailyLimitLine(limit: number): string {
  return `Includes up to ${limit} AI steps a day. You can switch it off any time on your Profile page.`;
}

export function describeProfileAiUnavailable(denialReason?: string | null): string {
  if (denialReason === "minor_policy") return WELCOME_COPY.profileAiUnavailableMinor;
  if (denialReason === "under_13") return WELCOME_COPY.profileAiUnavailableUnder13;
  if (denialReason === "kill_switch" || denialReason === "runtime_disabled") {
    return WELCOME_COPY.profileAiUnavailablePaused;
  }
  return WELCOME_COPY.profileAiUnavailableOff;
}
