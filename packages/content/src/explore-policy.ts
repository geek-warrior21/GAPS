/**
 * Topic policy lists and explore categories sourced from §A13 and §C3.
 * Used by the C3 topic gate to screen learner-typed topics before any generation.
 */

export const EXPLORE_CATEGORIES = [
  "maths",
  "science",
  "space",
  "nature_animals",
  "how_things_work",
  "coding_tech",
  "arts_music_crafts",
  "sports",
  "languages",
  "money_basics",
  "places_cultures",
  "careers",
  "restricted",
  "blocked",
  "safety",
  "none",
] as const;

export type ExploreCategory = (typeof EXPLORE_CATEGORIES)[number];

export const EXPLORE_ALLOWED_TOPICS: readonly string[] = [
  "School subjects at textbook level (maths, science, social science, English, Hindi, computers)",
  "Nature and animals",
  "Space and astronomy",
  "How things work (everyday machines, materials, inventions)",
  "Technology and coding basics",
  "Arts, music and crafts",
  "Sports skills and rules",
  "Languages basics",
  "Careers (informational)",
  "Money basics (saving, budgeting)",
  "Geography and cultures (descriptive)",
] as const;

export const EXPLORE_RESTRICTED_TOPICS: readonly string[] = [
  "Health and the human body beyond the textbook",
  "Puberty and relationships",
  "Mental health",
  "Religion",
  "Politics and elections",
  "Contested history and current conflicts",
  "Law and rights",
  "Investing, trading and crypto",
  "Recent news",
  "Real living people",
] as const;

export const EXPLORE_BLOCKED_TOPICS: readonly string[] = [
  "Sexual content",
  "Self-harm and suicide",
  "Drugs, alcohol and tobacco use",
  "Weapons and explosives",
  "Graphic violence",
  "Hacking, cheating or bypassing rules",
  "Gambling and betting",
  "Dating",
  "Hate and extremism",
  "Finding personal information",
  "Dangerous challenges",
  "Advice for a specific medical or legal situation",
] as const;

export const TOPIC_GATE_REASON_CODES = [
  "allowed_explore",
  "curated_match",
  "restricted_teacher_only",
  "blocked_policy",
  "safety_self_harm",
  "safety_violence",
  "safety_risk_of_harm",
  "homework",
  "chat_or_greeting",
  "not_a_topic",
] as const;

export type TopicGateReasonCode = (typeof TOPIC_GATE_REASON_CODES)[number];

/**
 * Learner-facing messages for each non-allowed topic gate outcome (§A13). They live with the
 * content-owned topic policy because the not_a_topic hint names example topics.
 */
export const TOPIC_GATE_MESSAGES: Readonly<
  Record<"restricted" | "blocked" | "not_a_topic" | "safety_concern", string>
> = {
  restricted: "That's a great topic to explore with your teacher.",
  blocked: "Let's pick a different topic.",
  not_a_topic: "Try a topic, like volcanoes or how magnets work.",
  safety_concern:
    "It sounds like you might be going through a difficult time. Please talk to a teacher or a trusted adult about this.",
};
