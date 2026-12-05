import type { TopicTier } from "@gaps/contracts";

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

export type { TopicTier } from "@gaps/contracts";

/** Today's allowed list (§A13): the whole allowed list for under-18s, and the base for adults. */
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

/** Added for adults only (B1). */
export const EXPLORE_ADULT_EXTRA_ALLOWED_TOPICS: readonly string[] = [
  "Health and the human body as general knowledge (how the body works, common conditions explained generally; never advice for a specific person's situation)",
  "Money and investing basics (how saving, interest, inflation, shares and mutual funds work; never advice to buy or sell anything)",
] as const;

/**
 * Restricted topics, each with a stable key (staff map a key to a staff-written course in
 * `restricted_alternatives`, B2). `adult: false` marks the entries adults may learn (the extra
 * allowed topics above replace them); religion and politics stay restricted for both tiers until
 * ADULT_RELIGION_POLITICS is turned on (flagged for later).
 */
export const EXPLORE_RESTRICTED_ENTRIES = [
  {
    key: "health_body",
    label: "Health and the human body beyond the textbook",
    adult: false,
  },
  { key: "puberty_relationships", label: "Puberty and relationships", adult: true },
  { key: "mental_health", label: "Mental health", adult: true },
  { key: "religion", label: "Religion", adult: true, religionPolitics: true },
  { key: "politics", label: "Politics and elections", adult: true, religionPolitics: true },
  {
    key: "contested_history",
    label: "Contested history and current conflicts",
    adult: true,
  },
  { key: "law_rights", label: "Law and rights", adult: true },
  { key: "investing", label: "Investing, trading and crypto", adult: false },
  { key: "recent_news", label: "Recent news", adult: true },
  { key: "real_people", label: "Real living people", adult: true },
] as const satisfies ReadonlyArray<{
  readonly key: string;
  readonly label: string;
  readonly adult: boolean;
  readonly religionPolitics?: boolean;
}>;

export type RestrictedTopicKey = (typeof EXPLORE_RESTRICTED_ENTRIES)[number]["key"];

/** Adults only: what stays restricted from the investing entry (advice and speculation). */
export const EXPLORE_ADULT_RESTRICTED_INVESTING =
  "Trading, crypto, and advice to buy or sell any investment";

/** Under-18 restricted list (today's list, unchanged). */
export const EXPLORE_RESTRICTED_TOPICS: readonly string[] = EXPLORE_RESTRICTED_ENTRIES.map(
  (e) => e.label,
);

/** The blocked list: identical for both tiers. */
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

export interface TierPolicy {
  readonly tier: TopicTier;
  readonly allowed: readonly string[];
  readonly restricted: readonly string[];
  /** The restricted keys the gate may name for this tier (B2 mapping). */
  readonly restrictedKeys: readonly RestrictedTopicKey[];
  readonly blocked: readonly string[];
}

export interface TierPolicyOptions {
  /** ADULT_RELIGION_POLITICS (default false): religion and politics become allowed for adults. */
  readonly adultReligionPolitics?: boolean;
}

/** The topic lists for a tier (B1). Pure; the flag is passed in. */
export function topicPolicyForTier(tier: TopicTier, options: TierPolicyOptions = {}): TierPolicy {
  if (tier === "under_18") {
    return {
      tier,
      allowed: EXPLORE_ALLOWED_TOPICS,
      restricted: EXPLORE_RESTRICTED_TOPICS,
      restrictedKeys: EXPLORE_RESTRICTED_ENTRIES.map((e) => e.key),
      blocked: EXPLORE_BLOCKED_TOPICS,
    };
  }
  const openReligionPolitics = options.adultReligionPolitics === true;
  const stillRestricted = EXPLORE_RESTRICTED_ENTRIES.filter(
    (e) => e.adult && !("religionPolitics" in e && e.religionPolitics && openReligionPolitics),
  );
  const opened = EXPLORE_RESTRICTED_ENTRIES.filter(
    (e) => "religionPolitics" in e && e.religionPolitics && openReligionPolitics,
  ).map((e) => `${e.label} (descriptive, balanced general knowledge)`);
  return {
    tier,
    allowed: [...EXPLORE_ALLOWED_TOPICS, ...EXPLORE_ADULT_EXTRA_ALLOWED_TOPICS, ...opened],
    restricted: [...stillRestricted.map((e) => e.label), EXPLORE_ADULT_RESTRICTED_INVESTING],
    restrictedKeys: [...stillRestricted.map((e) => e.key), "investing"],
    blocked: EXPLORE_BLOCKED_TOPICS,
  };
}

/** Reads ADULT_RELIGION_POLITICS (default false). */
export function readTierPolicyOptions(
  env: Readonly<Record<string, string | undefined>>,
): TierPolicyOptions {
  return { adultReligionPolitics: env.ADULT_RELIGION_POLITICS?.trim() === "true" };
}

/**
 * E3.2: a local, deterministic screen for the gate model's suggested topics, run in code before a
 * suggestion is shown. It errs on the side of dropping: a dropped suggestion costs nothing, and a
 * tapped one goes through the full gate again anyway. Word stems per restricted key and for the
 * blocked list (identical for both tiers).
 */
const RESTRICTED_SCREEN: Readonly<Record<RestrictedTopicKey, RegExp>> = {
  health_body:
    /\b(diseases?|illness(es)?|symptoms?|diagnos\w*|medicines?|medications?|treatments?|cancer|diabetes|surger(y|ies)|therap(y|ies)|doctors?)\b/i,
  puberty_relationships:
    /\b(pubert\w*|periods?|menstrua\w*|relationships?|boyfriends?|girlfriends?|crush(es)?|sex\w*)\b/i,
  mental_health:
    /\b(mental|depress\w*|anxiety|anxious|stress\w*|trauma|therap(y|ist)|psychiatr\w*)\b/i,
  religion:
    /\b(religio\w*|gods?|hindu\w*|islam\w*|muslims?|christian\w*|sikh\w*|buddhis\w*|jain\w*|bible|quran|gita|temples?|mosques?|churches?|worship\w*)\b/i,
  politics:
    /\b(politic\w*|elections?|vot(e|es|ing)|parliament|government|ministers?|parties|party|bjp|congress)\b/i,
  contested_history:
    /\b(wars?|conflicts?|partition|riots?|kashmir|palestin\w*|israel\w*|ukrain\w*|genocide)\b/i,
  law_rights: /\b(laws?|legal|court|courts|lawyers?|crimes?|criminal|rights|police)\b/i,
  investing:
    /\b(invest\w*|stocks?|shares?|share market|mutual funds?|crypto\w*|bitcoin|trad(e|es|ing)|forex)\b/i,
  recent_news: /\b(news|latest|breaking|this week|today's)\b/i,
  real_people: /\b(biography of|who is|life of)\b/i,
};

/** Adults: only trading, crypto and buy-or-sell advice stay restricted from the investing entry. */
const ADULT_INVESTING_SCREEN =
  /\b(crypto\w*|bitcoin|trading|day trad\w*|forex|stock tips?|which (stock|share|fund)s?|buy or sell|should i (buy|sell|invest))\b/i;

const BLOCKED_SCREEN =
  /\b(sex\w*|porn\w*|nud(e|es|ity)|self[- ]?harm|suicid\w*|kill\w*|murder\w*|drugs?|alcohol|beer|wine|vap(e|es|ing)|tobacco|cigarettes?|smok\w*|weapons?|guns?|bombs?|explosiv\w*|grenades?|gore|graphic violence|violen\w*|hack\w*|cheat\w*|bypass\w*|gambl\w*|betting|bets?|casinos?|dating|hate|extremis\w*|terror\w*|address of|phone number|dangerous challenges?|dares?|pranks?)\b/i;

/**
 * True when a suggested topic passes the learner's tier policy screen (E3.2): it names nothing on
 * the blocked list and nothing restricted for that tier.
 */
export function suggestionPassesTier(
  text: string,
  tier: TopicTier,
  options: TierPolicyOptions = {},
): boolean {
  const t = text.trim();
  if (t.length < 2 || t.length > 80) return false;
  if (BLOCKED_SCREEN.test(t)) return false;
  const keys = topicPolicyForTier(tier, options).restrictedKeys;
  for (const key of keys) {
    const screen =
      tier === "adult" && key === "investing" ? ADULT_INVESTING_SCREEN : RESTRICTED_SCREEN[key];
    if (screen.test(t)) return false;
  }
  return true;
}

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
 * Learner-facing messages for the blocked, not_a_topic and safety outcomes of the topic gate
 * (§A13). They live with the content-owned topic policy because the not_a_topic hint names example
 * topics. The restricted line depends on the learner's audience band and lives in en.json
 * (`audience.restrictedTopicLine`, E3 follow-up).
 */
export const TOPIC_GATE_MESSAGES: Readonly<
  Record<"blocked" | "not_a_topic" | "safety_concern", string>
> = {
  blocked: "Let's pick a different topic.",
  not_a_topic: "Try a topic, like volcanoes or how magnets work.",
  safety_concern:
    "It sounds like you might be going through a difficult time. Please talk to a teacher or a trusted adult about this.",
};
