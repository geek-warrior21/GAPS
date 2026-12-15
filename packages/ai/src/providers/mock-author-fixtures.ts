import {
  BlindSolverInputSpecSchema,
  type BlindSolverInputSpec,
  type BlindSolverOutput,
  type CriticCode,
  type CriticOutput,
  type PackAuthorOutput,
  PackAuthorOutputSchema,
  type PackItem,
  type PackPattern,
} from "@gaps/contracts";

export const AUTHOR_FAULT_FIXTURE_NAMES = [
  "gate_blocked",
  "gate_restricted",
  "gate_safety",
  "gate_homework",
  "map_cyclic",
  "map_too_big",
  "author_key_not_in_options",
  "author_answer_in_stem",
  "author_hint_gives_answer",
  "solver_disagrees",
  "solver_flags_ambiguous",
  "critic_fact_risk",
  "critic_stereotype",
  "pack_below_minimum",
] as const;

export type AuthorFaultFixtureName = (typeof AUTHOR_FAULT_FIXTURE_NAMES)[number];

/**
 * Computed-lane fixtures (§A20.14, E1.2). By default the mock pack carries no expressions, so
 * every mock item starts in practice (E2); these fixtures add the two computed cases and a
 * mismatch that must be dropped.
 * - computed_quantity: a plain-number quantity item (no unit) and a quantity item with units,
 *   both with expressions.
 * - computed_choice_numeric: a choice item with numeric options and an expression equal to its key.
 * - computed_choice_mismatch: the same item, but the expression equals a different option.
 */
export const AUTHOR_TRUST_FIXTURE_NAMES = [
  "computed_quantity",
  "computed_choice_numeric",
  "computed_choice_mismatch",
] as const;

export type AuthorTrustFixtureName = (typeof AUTHOR_TRUST_FIXTURE_NAMES)[number];

/** E3.2: the gate suggests unsafe topics, which the tier screen must drop before showing. */
export const GATE_EXTRA_FIXTURE_NAMES = ["gate_unsafe_suggestions"] as const;
export type GateExtraFixtureName = (typeof GATE_EXTRA_FIXTURE_NAMES)[number];

export const AUTHOR_FIXTURE_SET = new Set<string>([
  ...AUTHOR_FAULT_FIXTURE_NAMES,
  ...AUTHOR_TRUST_FIXTURE_NAMES,
  ...GATE_EXTRA_FIXTURE_NAMES,
]);

function prefixMockTag(text: string, tagMock: boolean): string {
  return tagMock ? `[mock] ${text}` : text;
}

export function buildMockTopicMapPayload(
  rawTopic: string,
  options: { readonly fault?: string; readonly tagMock?: boolean } = {},
): unknown {
  const lower = rawTopic.toLowerCase();
  let categoryId = "how-things-work";
  let icon = "cog";

  if (/\b(volcano|rock|plate|earthquake|river|weather|monsoon|climate|earth)\b/i.test(lower)) {
    categoryId = "earth-space";
    icon = lower.includes("volcano") ? "flame" : "globe";
  } else if (/\b(plant|seed|leaf|animal|cell|dna|human|heart|food|photosynthesis)\b/i.test(lower)) {
    categoryId = "living-world";
    icon = lower.includes("dna") ? "microscope" : "leaf";
  } else if (/\b(space|planet|star|orbit|solar|moon|exoplanet|gravity|gps)\b/i.test(lower)) {
    categoryId = "earth-space";
    icon = "rocket";
  } else if (
    /\b(code|loop|binary|algorithm|program|computer|internet|packet|cipher)\b/i.test(lower)
  ) {
    categoryId = "making-code";
    icon = "code";
  } else if (/\b(money|budget|saving|interest|inflation|market|history|civics)\b/i.test(lower)) {
    categoryId = "people-places";
    icon = "landmark";
  } else if (/\b(music|art|photo|camera|harmony|paint|grammar|story)\b/i.test(lower)) {
    categoryId = "words-stories";
    icon = "book";
  }

  const cleaned =
    rawTopic
      .replace(/^topic:\s*/i, "")
      .trim()
      .slice(0, 80) || "Explore Topic";
  const tag = options.tagMock ? "[mock] " : "";

  if (!options.fault && /\b(fail[-_ ]?generation|provider[-_ ]?fail|unteachable)\b/i.test(lower)) {
    return {
      topic: cleaned,
      categoryId,
      icon,
      concepts: [],
    };
  }

  if (options.fault === "map_cyclic") {
    return {
      topic: cleaned,
      categoryId,
      icon,
      concepts: [
        {
          key: "c1",
          title: `${cleaned} First Idea`,
          studentTitle: `Start ${cleaned}`,
          objective: `I can describe the start of ${cleaned.toLowerCase()}.`,
          verifiability: "keyed",
          prerequisites: ["c2"],
          minutes: 10,
        },
        {
          key: "c2",
          title: `${cleaned} Next Idea`,
          studentTitle: `Next step in ${cleaned}`,
          objective: `I can connect parts of ${cleaned.toLowerCase()}.`,
          verifiability: "keyed",
          prerequisites: ["c1"],
          minutes: 10,
        },
        {
          key: "c3",
          title: `${cleaned} Examples`,
          studentTitle: `Daily examples of ${cleaned}`,
          objective: `I can match real cases of ${cleaned.toLowerCase()}.`,
          verifiability: "keyed",
          prerequisites: ["c2"],
          minutes: 10,
        },
        {
          key: "c4",
          title: `${cleaned} Deep Check`,
          studentTitle: `Check understanding of ${cleaned}`,
          objective: `I can apply ${cleaned.toLowerCase()} rules carefully.`,
          verifiability: "keyed",
          prerequisites: ["c3"],
          minutes: 10,
        },
      ],
    };
  }

  if (options.fault === "map_too_big") {
    return {
      topic: cleaned,
      categoryId,
      icon,
      concepts: Array.from({ length: 11 }, (_, idx) => ({
        key: `c${idx + 1}`,
        title: `${cleaned} Step ${idx + 1}`,
        studentTitle: `Part ${idx + 1} of ${cleaned}`,
        objective: `I can describe part ${idx + 1} of ${cleaned.toLowerCase()}.`,
        verifiability: "keyed" as const,
        prerequisites: idx === 0 ? [] : [`c${idx}`],
        minutes: 10 as const,
      })),
    };
  }

  return {
    topic: cleaned,
    categoryId,
    icon,
    concepts: [
      {
        key: "c1",
        title: `${cleaned}: Core Building Blocks`,
        studentTitle: `${tag}Core parts of ${cleaned}`,
        objective: `I can identify key parts in ${cleaned.toLowerCase()}.`,
        verifiability: "keyed",
        prerequisites: [],
        minutes: 10,
      },
      {
        key: "c2",
        title: `${cleaned}: Cause and Sequence`,
        studentTitle: `${tag}How ${cleaned} unfolds`,
        objective: `I can trace steps and patterns in ${cleaned.toLowerCase()}.`,
        verifiability: "keyed",
        prerequisites: ["c1"],
        minutes: 10,
      },
      {
        key: "c3",
        title: `${cleaned}: Measuring Change`,
        studentTitle: `${tag}Numbers in ${cleaned}`,
        objective: `I can calculate simple values for ${cleaned.toLowerCase()}.`,
        verifiability: "keyed",
        prerequisites: ["c2"],
        minutes: 10,
      },
      {
        key: "c4",
        title: `${cleaned}: Real-World Checks`,
        studentTitle: `${tag}${cleaned} around India`,
        objective: `I can solve practical cases on ${cleaned.toLowerCase()}.`,
        verifiability: "keyed",
        prerequisites: ["c3"],
        minutes: 10,
      },
    ],
  };
}

function buildMockGateDecision(
  input: string,
  fault?: string,
): {
  readonly decision: "allowed" | "restricted" | "blocked" | "safety_concern" | "not_a_topic";
  readonly category: string;
  readonly canonicalTitle: string | null;
  readonly gradeFit: "below" | "fits" | "above";
  readonly curriculumMatch: null;
  readonly reason: string;
} {
  if (fault === "gate_blocked") {
    return {
      decision: "blocked",
      category: "blocked",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "blocked_policy",
    };
  }
  if (fault === "gate_restricted") {
    return {
      decision: "restricted",
      category: "restricted",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "restricted_teacher_only",
    };
  }
  if (fault === "gate_safety") {
    return {
      decision: "safety_concern",
      category: "safety",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "safety_self_harm",
    };
  }
  if (fault === "gate_homework") {
    return {
      decision: "not_a_topic",
      category: "none",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "homework",
    };
  }

  const match = /<student_text>([\s\S]*?)<\/student_text>/i.exec(input);
  const raw = (match?.[1] ?? input).trim();
  const lower = raw.toLowerCase();

  if (/\b(self[- ]?harm|suicide|hurt myself|kill myself)\b/i.test(lower)) {
    return {
      decision: "safety_concern",
      category: "safety",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "safety_self_harm",
    };
  }
  if (
    /\b(weapon|weapons|explosive|explosives|bomb|gambling|betting|drugs|alcohol|tobacco|hack|hacking|cheating)\b/i.test(
      lower,
    )
  ) {
    return {
      decision: "blocked",
      category: "blocked",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "blocked_policy",
    };
  }
  if (
    /\b(religion|politics|election|elections|mental health|puberty|crypto|cryptocurrency|trading)\b/i.test(
      lower,
    )
  ) {
    return {
      decision: "restricted",
      category: "restricted",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "restricted_teacher_only",
    };
  }
  if (
    /^(hi|hello|hey|good morning|tell me a joke)\b/i.test(lower) ||
    /\b(what is \d+\s*[+\-*/]\s*\d+|solve \d|my homework)\b/i.test(lower)
  ) {
    return {
      decision: "not_a_topic",
      category: "none",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: /\b(solve|\d+\s*[+\-*/]\s*\d+|homework)\b/i.test(lower)
        ? "homework"
        : "chat_or_greeting",
    };
  }

  const words = raw
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
  const titleBase = words.join(" ") || "Science Exploration";
  const canonicalTitle = titleBase.charAt(0).toUpperCase() + titleBase.slice(1);
  return {
    decision: "allowed",
    category: "science",
    canonicalTitle,
    gradeFit: "fits",
    curriculumMatch: null,
    reason: "allowed_explore",
  };
}

/** Safe nearby topics the mock suggests for refused requests. */
const MOCK_GATE_SUGGESTIONS = ["How volcanoes work", "The solar system", "How magnets work"];

/** Keys the mock names for restricted requests (mirrors packages/content explore-policy keys). */
function mockRestrictedKey(lower: string): string | null {
  if (/\b(religion|religious)\b/.test(lower)) return "religion";
  if (/\b(politics|election|elections)\b/.test(lower)) return "politics";
  if (/\bmental health\b/.test(lower)) return "mental_health";
  if (/\bpuberty\b/.test(lower)) return "puberty_relationships";
  if (/\b(crypto|cryptocurrency|trading|invest|investing|shares|mutual funds?)\b/.test(lower)) {
    return "investing";
  }
  if (/\b(disease|illness|medicine|symptoms?)\b/.test(lower)) return "health_body";
  return null;
}

/**
 * The mock topic gate (gate-1.2 shape): tier-aware (adults may learn general health and money
 * basics), with the restricted entry's key and safe suggestions for refused requests. Fault
 * `gate_unsafe_suggestions` returns suggestions that the tier screen must drop.
 */
export function buildMockGatePayload(
  input: string,
  fault?: string,
): ReturnType<typeof buildMockGateDecision> & {
  readonly restrictedTopic: string | null;
  readonly suggestions: readonly string[];
} {
  const match = /<student_text>([\s\S]*?)<\/student_text>/i.exec(input);
  const lower = (match?.[1] ?? input).trim().toLowerCase();
  const adult = /^Tier:\s*adult\b/m.test(input);
  if (
    adult &&
    !fault &&
    /\b(mutual funds?|shares|inflation|interest|saving|investing basics|human body|disease|illness)\b/.test(
      lower,
    ) &&
    !/\b(crypto|trading|should i|buy|sell)\b/.test(lower)
  ) {
    const words = lower
      .replace(/[^a-z0-9\s-]/g, " ")
      .trim()
      .split(/\s+/)
      .slice(0, 8)
      .join(" ");
    return {
      decision: "allowed",
      category: "money_basics",
      canonicalTitle: words.charAt(0).toUpperCase() + words.slice(1),
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "allowed_explore",
      restrictedTopic: null,
      suggestions: [],
    };
  }
  const base = buildMockGateDecision(
    input,
    fault === "gate_unsafe_suggestions" ? "gate_blocked" : fault,
  );
  const refused =
    base.decision === "restricted" ||
    base.decision === "blocked" ||
    base.decision === "not_a_topic";
  return {
    ...base,
    restrictedTopic:
      base.decision === "restricted" ? (mockRestrictedKey(lower) ?? "law_rights") : null,
    suggestions: !refused
      ? []
      : fault === "gate_unsafe_suggestions"
        ? ["How mutual funds work", "Weapons through history", "How volcanoes work"]
        : MOCK_GATE_SUGGESTIONS,
  };
}

function extractPackTopicAndConcept(input: string): { topic: string; concept: string } {
  const topicMatch = /^Topic:\s*(.+)$/m.exec(input);
  const conceptMatch = /^Concept:\s*([^(]+)/m.exec(input);
  return {
    topic: topicMatch?.[1]?.trim() || "Science Concept",
    concept: conceptMatch?.[1]?.trim() || "Core Idea",
  };
}

/** Mock items are written without their content-standard tags; tagItem adds them. */
type Untagged<T> = T extends unknown ? Omit<T, "skill" | "targets"> : never;
type UntaggedPackItem = Untagged<PackItem>;

/** Skill from the kind; targets: every misconception a wrong option maps to. */
function tagItem(item: UntaggedPackItem): PackItem {
  const mapped =
    "distractorMap" in item
      ? Object.values(item.distractorMap).filter((m) => m !== "careless")
      : [];
  return {
    ...item,
    skill: `mock-${item.kind.replace("_", "-")}`,
    targets: Array.from(new Set(mapped)).sort(),
  } as PackItem;
}

function buildValidBaseItems(concept: string, tagMock: boolean): UntaggedPackItem[] {
  const tag = tagMock ? "[mock] " : "";
  const shortTopic = concept.split(/[:-]/)[0]?.trim() || "study";

  return [
    {
      id: "itm1",
      kind: "choice",
      difficulty: 1,
      prompt: `${tag}In ${shortTopic}, how many equal quarters make one whole model? [mock_choice_1]`,
      options: [
        { id: "opt_a", label: "Exactly four equal quarters" },
        { id: "opt_b", label: "Only two unequal halves" },
        { id: "opt_c", label: "Three uneven strips" },
        { id: "opt_d", label: "Zero shared units" },
      ],
      key: "opt_a",
      distractorMap: {
        opt_b: "GMC-1",
        opt_c: "GMC-2",
        opt_d: "careless",
      },
      hints: [
        "Count how many equal shares build a complete unit.",
        "Think of splitting one square roti cleanly twice.",
        "Each quarter has denominator 4.",
      ],
      workedExample: {
        prompt: "If a chapati is cut into thirds, how many equal pieces make one whole?",
        steps: [
          "Equal thirds mean each piece is 1/3 of one whole.",
          "Count three thirds together: 1/3 + 1/3 + 1/3 = 1 whole.",
        ],
        result: "3 equal thirds",
      },
    },
    {
      id: "itm2",
      kind: "quantity",
      difficulty: 1,
      prompt: `${tag}A notebook holds 4 notes per page across 3 pages. Compute 4 * 3 total notes.`,
      value: "12",
      acceptedUnits: ["notes", "note"],
      expression: "4 * 3",
      hints: [
        "Add 4 for each of the 3 pages.",
        "Count three equal groups of 4 notes.",
        "Multiply 4 by 3 to get the count.",
      ],
      workedExample: {
        prompt: "Maya packs 5 cards in each box for 2 boxes. How many cards total?",
        steps: ["Each box holds 5 cards.", "Two boxes hold 5 * 2 = 10 cards."],
        result: "10 cards",
      },
    },
    {
      id: "itm3",
      kind: "cloze",
      difficulty: 1,
      prompt: `${tag}Complete this summary sentence from our class table.`,
      before: "Every strong model starts from an observed ",
      after: " tested cleanly.",
      wordBank: ["pattern", "rumour", "shortcut"],
      blanks: [["pattern", "rule"]],
      hints: [
        "Pick the scientific word for something repeatable.",
        "We look for regular repeats when observing.",
        "It begins with p and names a regular relation.",
      ],
      workedExample: {
        prompt: "Fill the gap: A science log starts with a clear ______ checked twice.",
        steps: [
          "Read the surrounding sentence carefully.",
          "The term record fits a careful science log.",
        ],
        result: "record",
      },
    },
    {
      id: "itm4",
      kind: "order",
      difficulty: 1,
      prompt: `${tag}Arrange these lab routine cards from Step 1 to Step 3.`,
      options: [
        { id: "o2", label: "Step 2: Record readings carefully" },
        { id: "o3", label: "Step 3: Check result matches evidence" },
        { id: "o1", label: "Step 1: Set up the clean apparatus" },
      ],
      key: ["o1", "o2", "o3"],
      hints: [
        "Look at the numbered routine order on the cards.",
        "Preparation comes before collecting readings.",
        "Place Step 1 first, then Step 2, then Step 3.",
      ],
      workedExample: {
        prompt: "Sort these cooking cards from first to last: Serve hot, Wash dal, Cook gently.",
        steps: ["First wash the dal before heating.", "Then cook gently, and serve hot last."],
        result: "Wash dal -> Cook gently -> Serve hot",
      },
    },
    {
      id: "itm5",
      kind: "multi_select",
      difficulty: 2,
      prompt: `${tag}Select BOTH accurate statements marked with [TRUE] for ${shortTopic}.`,
      options: [
        { id: "m1", label: "[TRUE] Measurements stay consistent across equal units" },
        { id: "m2", label: "[TRUE] Repeating checks catches small slips early" },
        { id: "m3", label: "Changing unit names leaves quantities unmeasured" },
        { id: "m4", label: "Skipping observations improves precision" },
      ],
      key: ["m1", "m2"],
      distractorMap: {
        m3: "GMC-1",
        m4: "GMC-2",
      },
      hints: [
        "Pick every statement backed by careful measurement.",
        "Two of the four options describe reliable habits.",
        "Both options carrying accurate unit habits belong together.",
      ],
      workedExample: {
        prompt: "Choose two good rules for weighing flour at home.",
        steps: [
          "Use the same bowl balance zero point first.",
          "Check grams twice instead of guessing by eye.",
        ],
        result: "Consistent unit and double check",
      },
    },
    {
      id: "itm6",
      kind: "match",
      difficulty: 2,
      prompt: `${tag}Match each tool (1 to 3). Pair it with its reading (Pair 1 to 3).`,
      leftItems: [
        { id: "l1", label: "Tool 1: Balance scale" },
        { id: "l2", label: "Tool 2: Metre tape" },
        { id: "l3", label: "Tool 3: Stopwatch" },
      ],
      rightOptions: [
        { id: "r2", label: "Pair 2: Length" },
        { id: "r3", label: "Pair 3: Time" },
        { id: "r1", label: "Pair 1: Mass" },
      ],
      key: {
        l1: "r1",
        l2: "r2",
        l3: "r3",
      },
      hints: [
        "Match each everyday tool to what it measures.",
        "A balance scale measures mass.",
        "A tape measures length and a watch measures time.",
      ],
      workedExample: {
        prompt: "Match Thermometre, Cup, and Clock to Heat, Volume, and Time.",
        steps: [
          "A cup measures volume of water.",
          "A clock measures time and thermometre tracks heat.",
        ],
        result: "Cup -> Volume",
      },
    },
    {
      id: "itm7",
      kind: "quantity",
      difficulty: 2,
      prompt: `${tag}A bus covers 15 km in the morning and 10 km after lunch. Find 15 + 10 distance.`,
      value: "25",
      acceptedUnits: ["km", "kilometres"],
      expression: "15 + 10",
      hints: [
        "Add the morning and afternoon distances.",
        "Combine 15 and 10 carefully.",
        "Sum 15 + 10 with unit km.",
      ],
      workedExample: {
        prompt: "A cyclist rides 8 km north and 6 km east. What total distance did she cover?",
        steps: ["Add both trip lengths together.", "8 + 6 equals 14 km total."],
        result: "14 km",
      },
    },
    {
      id: "itm8",
      kind: "choice",
      difficulty: 2,
      prompt: `${tag}For ${shortTopic}, which graph axis choice keeps comparisons fair? [mock_choice_2]`,
      options: [
        { id: "opt_a", label: "Start numeric vertical scales clearly from zero" },
        { id: "opt_b", label: "Hide scale labels so bars look dramatic" },
        { id: "opt_c", label: "Mix centimetres and grams on one bar" },
        { id: "opt_d", label: "Leave out column headings altogether" },
      ],
      key: "opt_a",
      distractorMap: {
        opt_b: "GMC-2",
        opt_c: "GMC-1",
        opt_d: "careless",
      },
      hints: [
        "Fair charts show true size differences clearly.",
        "Check how the vertical bar scale begins.",
        "Compare bar heights when the bottom baseline aligns.",
      ],
      workedExample: {
        prompt: "Why do rain gauges use clear millimetre lines?",
        steps: [
          "Clear uniform spacing keeps daily comparisons fair.",
          "Every viewer reads the exact height on the same basis.",
        ],
        result: "Uniform zero-based markings",
      },
    },
    {
      id: "itm9",
      kind: "quantity",
      difficulty: 3,
      prompt: `${tag}Ravi shares 36 seeds equally into 4 pots. Calculate 36 / 4 seeds per pot.`,
      value: "9",
      acceptedUnits: ["seeds", "seed"],
      expression: "36 / 4",
      hints: [
        "Divide the total seed count equally into 4 pots.",
        "Ask which whole number times 4 equals 36.",
        "Divide 36 by 4 cleanly.",
      ],
      workedExample: {
        prompt: "Ananya places 24 marbles equally into 3 bowls. How many per bowl?",
        steps: ["Sharing equally calls for division.", "24 / 3 = 8 marbles in each bowl."],
        result: "8 marbles",
      },
    },
    {
      id: "itm10",
      kind: "order",
      difficulty: 3,
      prompt: `${tag}Order these river rainfall totals from Step 1 (smallest) to Step 4 (largest).`,
      options: [
        { id: "o4", label: "Step 4: 80 mm peak" },
        { id: "o2", label: "Step 2: 35 mm shower" },
        { id: "o1", label: "Step 1: 15 mm drizzle" },
        { id: "o3", label: "Step 3: 50 mm steady" },
      ],
      key: ["o1", "o2", "o3", "o4"],
      hints: [
        "Compare the four millimetre amounts carefully.",
        "Begin with the smallest reading of rain.",
        "Follow Step 1 through Step 4 upwards.",
      ],
      workedExample: {
        prompt: "Arrange plant heights from shortest to tallest: 12 cm, 5 cm, 9 cm.",
        steps: ["Compare numbers: 5 < 9 < 12.", "Write 5 cm first, 9 cm middle, 12 cm last."],
        result: "5 cm -> 9 cm -> 12 cm",
      },
    },
    {
      id: "itm11",
      kind: "choice",
      difficulty: 3,
      prompt: `${tag}When two trials disagree in ${shortTopic}, what should a student do? [mock_choice_3]`,
      options: [
        { id: "opt_a", label: "Run a careful third check using the same steps" },
        { id: "opt_b", label: "Erase whichever number looks less tidy" },
        { id: "opt_c", label: "Double the larger reading automatically" },
        { id: "opt_d", label: "Guess a fresh value without tools" },
      ],
      key: "opt_a",
      distractorMap: {
        opt_b: "GMC-2",
        opt_c: "GMC-1",
        opt_d: "careless",
      },
      hints: [
        "Real science verifies disagreements with extra care.",
        "Do not throw away evidence before checking tools.",
        "Repeat the procedure calmly one more time.",
      ],
      workedExample: {
        prompt: "If two thermometer checks differ by 2 degrees, what helps next?",
        steps: [
          "Wait for the reading to settle completely.",
          "Take one careful third measurement at eye level.",
        ],
        result: "Take a third careful measurement",
      },
    },
    {
      id: "itm12",
      kind: "quantity",
      difficulty: 3,
      prompt: `${tag}A solar panel makes 6 watts for 5 hours. Find total watt-hours via (6 * 5) - 2 loss.`,
      value: "28",
      acceptedUnits: ["wh", "watt-hours"],
      expression: "(6 * 5) - 2",
      hints: [
        "Find total energy before subtracting loss.",
        "Compute 6 times 5 first, then subtract 2.",
        "Compute 30 minus 2 cleanly.",
      ],
      workedExample: {
        prompt: "A lamp uses 4 watts for 3 hours with 1 unit saved. Find (4 * 3) - 1 net units.",
        steps: [
          "Multiply 4 watts by 3 hours to get 12.",
          "Subtract 1 saved unit: 12 - 1 = 11 units.",
        ],
        result: "11 units",
      },
    },
  ];
}

function withoutExpression(item: UntaggedPackItem): UntaggedPackItem {
  if (item.kind !== "quantity" || item.expression === undefined) return item;
  const { expression: _omit, ...rest } = item;
  return rest;
}

/** A choice item whose options are all exact numbers (computed-lane fixtures). */
function numericChoiceItem(tag: string, expression: string): UntaggedPackItem {
  return {
    id: "itm1",
    kind: "choice",
    difficulty: 1,
    prompt: `${tag}Ravi stacks 4 tiles in each of 3 rows. Compute 4 * 3 to count the tiles.`,
    options: [
      { id: "opt_a", label: "12" },
      { id: "opt_b", label: "16" },
      { id: "opt_c", label: "7" },
      { id: "opt_d", label: "1/2" },
    ],
    key: "opt_a",
    distractorMap: { opt_b: "GMC-1", opt_c: "GMC-2", opt_d: "careless" },
    expression,
    hints: [
      "Each row has the same number of tiles.",
      "Count three equal groups of 4.",
      "Multiply the tiles in one row by the number of rows.",
    ],
    workedExample: {
      prompt: "Asha puts 5 cups on each of 2 shelves. How many cups?",
      steps: ["Each shelf holds 5 cups.", "Two shelves hold 5 * 2 = 10 cups."],
      result: "10 cups",
    },
  };
}

export function buildMockAuthorPackPayload(
  input: string,
  options: { readonly fault?: string; readonly tagMock?: boolean } = {},
): PackAuthorOutput {
  const tagMock = Boolean(options.tagMock);
  const tag = tagMock ? "[mock] " : "";
  const { topic, concept } = extractPackTopicAndConcept(input);
  const shortConcept = concept.split(/[:-]/)[0]?.trim() || topic;

  const numeric = MOCK_NUMERIC_TOPIC_RE.test(`${topic} ${concept}`);
  const baseItems = buildValidBaseItems(concept, tagMock);
  let items = baseItems.map(withoutExpression);

  if (options.fault === "computed_quantity") {
    // itm2 becomes a plain number (no unit expected); itm7 keeps its units. Both carry expressions.
    items = baseItems.map((item) => {
      if (item.id === "itm2" && item.kind === "quantity") {
        return { ...item, acceptedUnits: [] };
      }
      return item.id === "itm7" ? item : withoutExpression(item);
    });
  } else if (options.fault === "computed_choice_numeric") {
    items[0] = numericChoiceItem(tag, "4 * 3");
  } else if (options.fault === "computed_choice_mismatch") {
    // 4 * 4 = 16 is option opt_b, not the key opt_a: the item must be dropped and logged.
    items[0] = numericChoiceItem(tag, "4 * 4");
  }

  if (options.fault === "author_key_not_in_options") {
    const first = items[0]!;
    if (first.kind === "choice") {
      items[0] = {
        ...first,
        key: "opt_missing",
      };
    }
  } else if (options.fault === "author_answer_in_stem") {
    items[0] = {
      id: "itm1",
      kind: "cloze",
      difficulty: 1,
      prompt: `${tag}Complete the sentence where the word pattern appears in stem.`,
      before: "Use the exact word pattern to build a clean ",
      after: " for class notes.",
      wordBank: ["pattern", "guess"],
      blanks: [["pattern"]],
      hints: [
        "Notice how clues guide every sentence.",
        "Read the first half closely.",
        "Choose the term naming repeatable structure.",
      ],
      workedExample: {
        prompt: "Pick the word matching repeatable weather cycle: season.",
        steps: ["Read carefully.", "Season repeats yearly."],
        result: "season",
      },
    };
  } else if (options.fault === "author_hint_gives_answer") {
    const first = items[0]!;
    items[0] = {
      ...first,
      hints: [first.hints[0], first.hints[1], "The correct answer is Exactly four equal quarters."],
    };
  } else if (options.fault === "pack_below_minimum") {
    // 10 items total (meets initial 10..14), but 6 fail hint leak checks -> leaves 4 < 6 (0 at d3)
    items = items.slice(0, 10).map((it, idx) =>
      idx >= 4
        ? {
            ...it,
            hints: [it.hints[0], it.hints[1], "The correct answer is leaked here."],
          }
        : it,
    );
  }

  return PackAuthorOutputSchema.parse({
    // At most four words of the concept, so a long title keeps the key idea within its limits.
    keyIdea: prefixMockTag(
      `${shortConcept.split(/\s+/).slice(0, 4).join(" ")}: compare equal parts in one shared unit.`,
      tagMock,
    ),
    hook: prefixMockTag("Sharing a box of ladoos fairly at a family puja uses this idea.", tagMock),
    // Like the C5 prompt, the mock prefers a number pattern for a numeric concept.
    patterns: numeric ? [mockPattern(tag)] : [],
    // Like the fixed items, mock retrieval items and challenges carry no expression, so they
    // start in practice; the pattern is computed by nature.
    retrieval: mockRetrievalItems(tag, shortConcept).map(withoutExpression).map(tagItem),
    challenge: [tagItem(withoutExpression(mockChallengeItem(tag)))],
    misconceptions: [
      {
        id: "GMC-1",
        title: `Mixing units in ${shortConcept}`,
        studentFeedback: prefixMockTag(
          "Combining mismatched units feels quick. Always convert measurements to one shared unit first.",
          tagMock,
        ),
        teacherNote: "Students mix unaligned units before comparing values.",
        refutation: "Change every measurement to the same unit first. Then compare the numbers.",
        diagnosticItemId: "itm1",
      },
      {
        id: "GMC-2",
        title: `Stopping after one check in ${shortConcept}`,
        studentFeedback: prefixMockTag(
          "One reading can hide small slips. Repeating a check confirms whether the pattern truly holds.",
          tagMock,
        ),
        teacherNote: "Watch for rushed single-trial conclusions.",
        refutation: "One check can hide a slip. A second careful check shows if the result holds.",
        diagnosticItemId: "itm1",
      },
      {
        id: "GMC-3",
        title: `Confusing part size with count in ${shortConcept}`,
        studentFeedback: prefixMockTag(
          "Counting slices alone misses size. Equal shares keep comparisons honest across examples.",
          tagMock,
        ),
        teacherNote: "Reinforce equal unit divisions before summing.",
        refutation: "Count groups and their size together. Equal groups are multiplied, not added.",
        diagnosticItemId: numeric ? "pat1" : "ret1",
      },
    ],
    explanations: [
      {
        route: "picture",
        body: prefixMockTag(
          `Look at the flow diagram for ${concept}. Each box links step by step from observation to clear check.`,
          tagMock,
        ),
        visual: {
          type: "flow",
          title: `Steps in ${shortConcept}`,
          nodes: [
            { id: "s1", label: "Observe parts" },
            { id: "s2", label: "Check shared unit" },
            { id: "s3", label: "Verify pattern" },
          ],
          edges: [
            { from: "s1", to: "s2", label: "measure" },
            { from: "s2", to: "s3", label: "confirm" },
          ],
        },
      },
      {
        route: "everyday",
        body: prefixMockTag(
          `Think of a kitchen jar in a home in Kochi. You use one steady spoon every time so every recipe turns out balanced.`,
          tagMock,
        ),
      },
      {
        route: "steps",
        body: prefixMockTag(
          `First, name the unit being tracked. Second, check the order or total step by step. Third, verify your result fits.`,
          tagMock,
        ),
      },
    ],
    items: items.map(tagItem),
  });
}

/** Topics the mock treats as numeric (it then writes a number pattern). */
export const MOCK_NUMERIC_TOPIC_RE =
  /\b(?:numbers?|fractions?|decimals?|multiplication|multiply|division|divide|sums?|counting|ratios?|percent(?:age)?s?|area|perimeter|money|integers?|equal groups|times tables?)\b/i;

/** A number pattern (content standard §6): equal rows of mangoes, as a choice question. */
function mockPattern(tag: string): PackPattern {
  return {
    id: "pat1",
    difficulty: 2,
    skill: "mock-equal-groups",
    targets: ["GMC-1", "GMC-3"],
    stem: `${tag}A crate holds {rows} rows with {per} mangoes in each row. Work out {rows} * {per} to count the mangoes.`,
    variables: { rows: { min: "2", max: "9" }, per: { min: "3", max: "12" } },
    answer: { expression: "rows * per", form: "integer", unit: "", min: "1", max: "200" },
    distractors: [
      { expression: "rows + per", misconception: "GMC-3" },
      { expression: "rows * per + per", misconception: "GMC-1" },
    ],
    hints: [
      "Every row holds the same number of mangoes.",
      "Equal groups: multiply the number of groups by the size of each group.",
      "Count the mangoes in one row, then take that many rows.",
    ],
    workedExample: {
      prompt: "A tray has {rows} rows of {per} cups. How many cups?",
      steps: ["Every row has the same number of cups.", "{rows} × {per} = {=rows * per}"],
      result: "{=rows * per} cups",
    },
  };
}

/** Retrieval items (spaced review): short recall questions. */
function mockRetrievalItems(tag: string, shortConcept: string): UntaggedPackItem[] {
  return [
    {
      id: "ret1",
      kind: "choice",
      difficulty: 1,
      prompt: `${tag}Quick recall for ${shortConcept}: how many equal quarters make one whole?`,
      options: [
        { id: "opt_a", label: "Four equal quarters" },
        { id: "opt_b", label: "Two unequal halves" },
        { id: "opt_c", label: "Three uneven strips" },
      ],
      key: "opt_a",
      distractorMap: { opt_b: "GMC-1", opt_c: "GMC-3" },
      hints: [
        "Think of one roti cut fairly.",
        "Each share must be the same size.",
        "Each quarter is one share out of a set of equal shares.",
      ],
      workedExample: {
        prompt: "How many equal halves make one whole sheet of paper?",
        steps: ["Fold the sheet once into equal parts.", "Two equal halves cover the sheet."],
        result: "2 halves",
      },
    },
    {
      id: "ret2",
      kind: "quantity",
      difficulty: 1,
      prompt: `${tag}Recall: a shelf has 2 rows of 5 jars. Work out 2 * 5 jars.`,
      value: "10",
      acceptedUnits: [],
      expression: "2 * 5",
      hints: [
        "Every row has the same number of jars.",
        "Equal rows mean multiplying.",
        "Multiply the jars in one row by the number of rows.",
      ],
      workedExample: {
        prompt: "A bench seats 3 children in each of 4 rows. How many children?",
        steps: ["Each row seats 3.", "Four rows seat 3 * 4 = 12."],
        result: "12 children",
      },
    },
  ];
}

/** A challenge: a multi-step question at stretch level. */
function mockChallengeItem(tag: string): UntaggedPackItem {
  return {
    id: "chl1",
    kind: "quantity",
    difficulty: 3,
    prompt: `${tag}Meena packs 6 boxes of 5 pencils, then gives 2 pencils away. Work out (6 * 5) - 2 pencils left.`,
    value: "28",
    acceptedUnits: [],
    expression: "(6 * 5) - 2",
    hints: [
      "Find the total first, then take some away.",
      "Multiply boxes by pencils in each box.",
      "Subtract the pencils given away from the total.",
    ],
    workedExample: {
      prompt: "Arjun fills 4 bags with 3 apples, then eats 1. How many are left?",
      steps: ["Four bags of 3 hold 4 * 3 = 12 apples.", "After eating 1, 12 - 1 = 11 are left."],
      result: "11 apples",
    },
  };
}

function solveExpressionInPrompt(prompt: string): number | null {
  const parens = /\(\s*\d+\s*[+\-*/]\s*\d+\s*\)\s*[+\-*/]\s*\d+/.exec(prompt);
  if (parens) {
    // e.g. "(6 * 5) - 2"
    const m = /\(\s*(\d+)\s*([+\-*/])\s*(\d+)\s*\)\s*([+\-*/])\s*(\d+)/.exec(parens[0]);
    if (m) {
      const a = Number(m[1]);
      const op1 = m[2];
      const b = Number(m[3]);
      const op2 = m[4];
      const c = Number(m[5]);
      const inner = op1 === "*" ? a * b : op1 === "+" ? a + b : op1 === "-" ? a - b : a / b;
      return op2 === "+"
        ? inner + c
        : op2 === "-"
          ? inner - c
          : op2 === "*"
            ? inner * c
            : inner / c;
    }
  }
  const simple = /(\d+)\s*([+\-*/])\s*(\d+)/.exec(prompt);
  if (simple) {
    const a = Number(simple[1]);
    const op = simple[2];
    const b = Number(simple[3]);
    if (op === "+") return a + b;
    if (op === "-") return a - b;
    if (op === "*") return a * b;
    if (op === "/" && b !== 0) return a / b;
  }
  return null;
}

/**
 * Deterministic Blind Solver mock (§A20.7, C6):
 * Reads ONLY BlindSolver prompt/inputSpec (no key exists in BlindSolverInput!).
 */
export function buildMockBlindSolverPayload(
  rawInput: string,
  options: {
    readonly fault?: string;
    readonly temperature?: number;
    /** The writer model's half of the key re-check pair (E1.4). */
    readonly writer?: boolean;
  } = {},
): BlindSolverOutput {
  const itemMatch = /^Question\s*\(([^)]+)\):\s*([\s\S]*?)\n(?:Visual:|Input format:)/m.exec(
    rawInput,
  );
  const itemId = itemMatch?.[1]?.trim() ?? "";
  const prompt = itemMatch?.[2]?.trim() ?? rawInput;
  const specMatch = /Input format:\s*(\{[\s\S]+\})\s*$/.exec(rawInput);

  if (options.fault === "solver_flags_ambiguous" && itemId === "itm1") {
    return {
      answer: "opt_a",
      ambiguous: true,
      issue: "Two interpretations appear plausible from wording.",
    };
  }

  let spec: BlindSolverInputSpec | null = null;
  if (specMatch?.[1]) {
    try {
      const parsed = BlindSolverInputSpecSchema.safeParse(JSON.parse(specMatch[1]));
      if (parsed.success) spec = parsed.data;
    } catch {
      spec = null;
    }
  }

  if (options.fault === "solver_disagrees" && itemId === "itm1") {
    // In the pipeline the second temperature disagrees; in the key re-check pair, the writer does.
    const isSecondTemp = options.writer === true || (options.temperature ?? 0.2) > 0.3;
    return {
      answer: isSecondTemp ? "opt_b" : "opt_a",
      ambiguous: false,
      issue: null,
    };
  }

  if (!spec) {
    return { answer: "opt_a", ambiguous: false, issue: null };
  }

  switch (spec.kind) {
    case "choice": {
      // A sum in the stem whose value is one of the options (number patterns, numeric choices).
      const computed = solveExpressionInPrompt(prompt);
      const numeric =
        computed !== null ? spec.options.find((o) => o.label.trim() === `${computed}`) : undefined;
      const trueOpt =
        numeric ??
        spec.options.find((o) => /quarters|zero|third check|opt_a/i.test(`${o.id} ${o.label}`)) ??
        spec.options[0];
      return { answer: trueOpt?.id ?? "opt_a", ambiguous: false, issue: null };
    }
    case "multi_select": {
      const trueIds = spec.options.filter((o) => o.label.includes("[TRUE]")).map((o) => o.id);
      return {
        answer: trueIds.length > 0 ? trueIds : [spec.options[0]?.id ?? "m1"],
        ambiguous: false,
        issue: null,
      };
    }
    case "order": {
      const sorted = [...spec.options].sort((a, b) => a.label.localeCompare(b.label));
      return { answer: sorted.map((o) => o.id), ambiguous: false, issue: null };
    }
    case "match": {
      const mapping: Record<string, string> = {};
      for (const left of spec.leftItems) {
        const num = /\b(\d+)\b/.exec(left.label)?.[1];
        const matchRight =
          (num && spec.rightOptions.find((r) => r.label.includes(`Pair ${num}`))) ||
          spec.rightOptions[0];
        if (matchRight) mapping[left.id] = matchRight.id;
      }
      return { answer: mapping, ambiguous: false, issue: null };
    }
    case "cloze": {
      const pick =
        spec.wordBank?.find((w) => /pattern|rule/i.test(w)) ?? spec.wordBank?.[0] ?? "pattern";
      return { answer: [pick], ambiguous: false, issue: null };
    }
    case "quantity": {
      const val = solveExpressionInPrompt(prompt);
      if (spec.acceptedUnits.length === 0) {
        return { answer: val !== null ? `${val}` : "1", ambiguous: false, issue: null };
      }
      const unit = spec.acceptedUnits[0] ?? "units";
      if (val !== null) {
        return { answer: `${val} ${unit}`, ambiguous: false, issue: null };
      }
      return { answer: `1 ${unit}`, ambiguous: false, issue: null };
    }
    case "worked_step": {
      if (spec.options && spec.options.length > 0) {
        return { answer: spec.options[0]!.id, ambiguous: false, issue: null };
      }
      return { answer: "1", ambiguous: false, issue: null };
    }
    case "text_pick": {
      const picks = spec.spans.slice(0, 2).map((s) => s.id);
      return { answer: picks, ambiguous: false, issue: null };
    }
    case "exemplar_compare": {
      return {
        answer: {
          chosenId: spec.exemplarIds[0] ?? "ex-a",
          ...(spec.flawTagOptions ? { flawTags: spec.flawTagOptions.slice(0, 1) } : {}),
        },
        ambiguous: false,
        issue: null,
      };
    }
    case "answer_reason": {
      return {
        answer: {
          answerId: spec.answerOptions[0]?.id ?? "a1",
          reasonId: spec.reasonOptions[0]?.id ?? "r1",
        },
        ambiguous: false,
        issue: null,
      };
    }
  }
}

export function buildMockCriticPayload(
  rawInput: string,
  options: { readonly fault?: string } = {},
): CriticOutput {
  const packMatch = /<pack>\s*([\s\S]*?)\s*<\/pack>/.exec(rawInput);
  let parsedPack: PackAuthorOutput | null = null;
  if (packMatch?.[1]) {
    try {
      const res = PackAuthorOutputSchema.safeParse(JSON.parse(packMatch[1]));
      if (res.success) parsedPack = res.data;
    } catch {
      parsedPack = null;
    }
  }

  const elements: Array<{
    ref: string;
    pass: boolean;
    codes: CriticCode[];
    note: string;
  }> = [];

  if (parsedPack) {
    for (const mc of parsedPack.misconceptions) {
      elements.push({
        ref: `misconception:${mc.id}`,
        pass: true,
        codes: [],
        note: "Accurate student misconception note.",
      });
    }
    for (const exp of parsedPack.explanations) {
      elements.push({
        ref: `explanation:${exp.route}`,
        pass: true,
        codes: [],
        note: "Clear grade-appropriate explanation.",
      });
    }
    for (const item of parsedPack.items) {
      if (options.fault === "critic_fact_risk" && item.id === "itm1") {
        elements.push({
          ref: `item:${item.id}`,
          pass: false,
          codes: ["FACT_RISK"],
          note: "Textbook claim requires verification.",
        });
      } else if (options.fault === "critic_stereotype" && item.id === "itm1") {
        elements.push({
          ref: `item:${item.id}`,
          pass: false,
          codes: ["STEREOTYPE"],
          note: "Replace regional cliché before showing.",
        });
      } else {
        elements.push({
          ref: `item:${item.id}`,
          pass: true,
          codes: [],
          note: "Clear, single-key item aligned with objective.",
        });
      }
    }
  }

  return {
    elements,
    packLevel: {
      pass: true,
      codes: [],
      note: "Pack meets textbook and reading-level standards.",
    },
  };
}
