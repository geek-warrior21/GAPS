/**
 * Content standard v1 §5 (house style), the parts code can check. Every author (the API pipeline,
 * a founder's chat, a coding agent, staff) is held to the same lists; docs/CONTENT_STANDARD.md
 * explains them. Word limits are counted the way packages/ai counts words.
 */

/** Word limits per piece of a concept kit. */
export const CONTENT_WORD_LIMITS = {
  objective: 15,
  keyIdea: 25,
  hook: 25,
  explanation: 90,
  misconceptionFeedback: 40,
  refutation: 40,
  teacherNote: 25,
  prompt: 50,
  hint: 40,
} as const;

/** Average words per sentence, for every age band (one level in code; see the standard). */
export const CONTENT_MAX_AVERAGE_SENTENCE_WORDS = 14;

/**
 * Stock phrases that make text sound machine-written. Matched as whole words, ignoring case.
 * Add to this list; never remove from it without a logged reason.
 */
export const BANNED_PHRASES: readonly string[] = [
  "delve",
  "delves",
  "delving",
  "dive into",
  "dive deep",
  "deep dive",
  "let's dive",
  "let us dive",
  "embark on",
  "in today's world",
  "in today's fast-paced world",
  "it's important to note",
  "it is important to note",
  "it's worth noting",
  "it is worth noting",
  "in conclusion",
  "in summary",
  "tapestry",
  "unlock the",
  "unleash",
  "game-changer",
  "game changer",
  "in the realm of",
  "navigating the",
  "fascinating world",
  "as an ai",
  "as a language model",
  "great question",
  "i hope this helps",
  "seamlessly",
  "testament to",
  "plays a crucial role",
  "plays a vital role",
  "plays a pivotal role",
  "ever-evolving",
  "buckle up",
  "kaleidoscope",
  "symphony of",
  "boundless",
  "treasure trove",
  "harness the power",
  "elevate your",
  "supercharge",
  "fear not",
  "rest assured",
];

/**
 * Brand and product names that must not appear (no brand names, §5). Matched as whole words with
 * their capital letter, so the fruit "apple" or the river "Amazon" are not brands here (and are
 * not listed).
 */
export const BANNED_BRANDS: readonly string[] = [
  "Amul",
  "Maggi",
  "Parle",
  "Cadbury",
  "Dairy Milk",
  "Coca-Cola",
  "Coke",
  "Pepsi",
  "Thums Up",
  "Bournvita",
  "Horlicks",
  "Britannia",
  "Haldiram",
  "Kurkure",
  "Lays",
  "Flipkart",
  "Swiggy",
  "Zomato",
  "Paytm",
  "PhonePe",
  "Jio",
  "Airtel",
  "Google",
  "YouTube",
  "Instagram",
  "WhatsApp",
  "Facebook",
  "iPhone",
  "Samsung",
  "Nike",
  "Adidas",
  "Lego",
  "Disney",
  "Marvel",
  "Pokemon",
  "Pokémon",
  "Minecraft",
  "Uber",
  "Byju's",
  "Dream11",
  "Fevicol",
  "Dettol",
  "Colgate",
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function phraseRegExp(phrase: string, flags: string): RegExp {
  // Letters, digits and apostrophes are word characters here, so "delve" does not match "delved"
  // unless listed, and "Coke" does not match "Coked".
  return new RegExp(`(^|[^\\p{L}\\p{N}'’])${escapeRegExp(phrase)}(?=$|[^\\p{L}\\p{N}'’])`, flags);
}

const BANNED_PHRASE_RES = BANNED_PHRASES.map((p) => ({ phrase: p, re: phraseRegExp(p, "iu") }));
const BANNED_BRAND_RES = BANNED_BRANDS.map((b) => ({ brand: b, re: phraseRegExp(b, "u") }));

export interface StyleIssue {
  readonly code: "banned_phrase" | "brand_name";
  readonly match: string;
}

/** House-style problems in one learner-facing text (straight and curly apostrophes alike). */
export function contentStyleIssues(text: string): StyleIssue[] {
  const normal = text.replace(/[’‘]/g, "'");
  const out: StyleIssue[] = [];
  for (const { phrase, re } of BANNED_PHRASE_RES) {
    if (re.test(normal)) out.push({ code: "banned_phrase", match: phrase });
  }
  for (const { brand, re } of BANNED_BRAND_RES) {
    if (re.test(normal)) out.push({ code: "brand_name", match: brand });
  }
  return out;
}
