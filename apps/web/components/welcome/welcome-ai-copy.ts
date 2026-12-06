/** /welcome AI-help step copy; loads with the AI step (Session 10). */
export const WELCOME_AI_COPY = {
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
} as const;

export function formatAiDailyLimitLine(limit: number): string {
  return `Includes up to ${limit} AI steps a day. You can switch it off any time on your Profile page.`;
}
