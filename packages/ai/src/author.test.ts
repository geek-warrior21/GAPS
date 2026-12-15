import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type AuthorPackInput,
  type PackItem,
  AuthorPackInputSchema,
  type AuthorTopicMapInput,
  AuthorTopicMapInputSchema,
  type BlindSolverInput,
  BlindSolverInputSchema,
  type CriticInput,
  CriticInputSchema,
  KNOWLEDGE_TYPES,
  formatGradeBandForPrompt,
  validateTopicFileV2,
} from "@gaps/contracts";
import {
  MockProvider,
  TopicGateDecisionSchema,
  buildAuthorPackPrompt,
  buildBlindSolverPrompt,
  buildCriticPrompt,
  buildTopicGatePrompt,
  buildTopicMapPrompt,
  computedLaneKind,
  createMockV2AuthorRunner,
  readAuthorEnv,
  resolveGroqModelForPurpose,
  resolveOpenAiModelForPurpose,
  runAuthorTopicPipeline,
  runPackAuthorPipeline,
  runV2TopicAuthorPipeline,
} from "./index";

const EXPLORE_CATEGORIES = new Set([
  "earth-space",
  "living-world",
  "how-things-work",
  "people-places",
  "words-stories",
  "making-code",
]);
const ICON_IDS = new Set(["flame", "globe", "leaf", "microscope", "rocket", "cog", "code", "book"]);
const CURATED_IDS = new Set(["MATH-FRAC-PART"]);

function makeSamplePackInput(overrides: Partial<AuthorPackInput> = {}): AuthorPackInput {
  return {
    gradeBand: 7,
    locale: "en-IN",
    topicTitle: "Volcanoes",
    conceptKey: "c1",
    conceptTitle: "Volcanoes: Core Building Blocks",
    studentTitle: "Core parts of Volcanoes",
    objective: "I can identify key parts in volcanoes.",
    earlierConcepts: [],
    ...overrides,
  };
}

describe("@gaps/ai §I14, §A12, §A20.3 & §B8 author pipeline", () => {
  it("I14 type-level & runtime test: C4-C7 input types contain zero learner fields", () => {
    expectTypeOf<
      "studentId" extends keyof AuthorTopicMapInput ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<"studentId" extends keyof AuthorPackInput ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<
      "studentId" extends keyof BlindSolverInput ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<"studentId" extends keyof CriticInput ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"cohortId" extends keyof AuthorPackInput ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"snapshot" extends keyof CriticInput ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<
      "userId" extends keyof AuthorTopicMapInput ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<"email" extends keyof AuthorPackInput ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<
      "displayName" extends keyof BlindSolverInput ? true : false
    >().toEqualTypeOf<false>();
    expectTypeOf<"beliefs" extends keyof CriticInput ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<"attempts" extends keyof AuthorPackInput ? true : false>().toEqualTypeOf<false>();

    expect(
      AuthorTopicMapInputSchema.safeParse({
        gradeBand: 6,
        canonicalTitle: "Volcanoes",
        curatedConceptIds: [],
        exploreCategoryIds: ["earth-space"],
        iconIds: ["flame"],
        studentId: "stu_SECRET",
      }).success,
    ).toBe(false);

    expect(
      AuthorPackInputSchema.safeParse({
        ...makeSamplePackInput(),
        userId: "usr_SECRET",
      }).success,
    ).toBe(false);

    expect(
      BlindSolverInputSchema.safeParse({
        gradeBand: 6,
        itemId: "itm1",
        prompt: "Pick one",
        inputSpec: { kind: "quantity", acceptedUnits: ["cm"] },
        studentId: "stu_SECRET",
      }).success,
    ).toBe(false);

    expect(
      CriticInputSchema.safeParse({
        gradeBand: 6,
        objective: "I can check",
        pack: { misconceptions: [], explanations: [], items: [] },
        cohortId: "coh_SECRET",
      }).success,
    ).toBe(false);
  });

  it("§A20.3 formats Class 6-12, college, and other without 'Class college' or 'Class other'", () => {
    expect(formatGradeBandForPrompt(6)).toBe("Class 6");
    expect(formatGradeBandForPrompt("12")).toBe("Class 12");
    expect(formatGradeBandForPrompt("college")).toBe("first-year college");
    expect(formatGradeBandForPrompt("other")).toBe("a curious beginner, plain English");

    const mapCollege = buildTopicMapPrompt({
      gradeBand: "college",
      canonicalTitle: "Thermodynamics",
      curatedConceptIds: [],
      exploreCategoryIds: ["how-things-work"],
      iconIds: ["cog"],
    });
    expect(mapCollege.system).toContain("first-year college");
    expect(mapCollege.system).not.toContain("Class college");

    const authorOther = buildAuthorPackPrompt(makeSamplePackInput({ gradeBand: "other" }));
    expect(authorOther.system).toContain("a curious beginner, plain English");
    expect(authorOther.system).not.toContain("Class other");

    const gateCollege = buildTopicGatePrompt({
      scrubbedText: "quantum dots",
      gradeBand: "college",
      tier: "adult",
      categories: ["science"],
      curatedConceptIds: [],
      allowed: ["science"],
      restricted: ["politics"],
      blocked: ["weapons"],
      reasonCodes: ["allowed_explore"],
    });
    expect(gateCollege.input).toContain("Grade band: first-year college");

    const solverOther = buildBlindSolverPrompt({
      gradeBand: "other",
      itemId: "itm1",
      prompt: "Pick one",
      inputSpec: { kind: "quantity", acceptedUnits: ["m"] },
    });
    expect(solverOther.system).toContain("a curious beginner, plain English");
    expect(solverOther.system).not.toContain("Class other");

    const mc = (id: string) => ({
      id,
      title: "T",
      studentFeedback: "Note.",
      teacherNote: "Watch.",
      refutation: "True idea.",
      diagnosticItemId: "itm1",
    });
    const criticPack = {
      keyIdea: "Key.",
      hook: "Hook.",
      misconceptions: [mc("GMC-1"), mc("GMC-2")],
      explanations: [{ route: "everyday" as const, body: "Short." }],
      items: [],
      patterns: [],
      retrieval: [],
      challenge: [],
    };
    const criticCollege = buildCriticPrompt({
      gradeBand: "college",
      objective: "Obj",
      pack: criticPack,
    });
    expect(criticCollege.system).toContain("first-year college");
    expect(criticCollege.system).not.toContain("Class college");
  });

  it("full mock author topic pipeline produces 4 concepts, T3 packs, zero learner PII, and distinct solver temperatures", async () => {
    const mock = new MockProvider();
    const res = await runAuthorTopicPipeline({
      mapInput: {
        gradeBand: 6,
        canonicalTitle: "Volcanoes",
        curatedConceptIds: ["MATH-FRAC-PART"],
        exploreCategoryIds: [...EXPLORE_CATEGORIES],
        iconIds: [...ICON_IDS],
      },
      gradeBand: 6,
      fallbackCategoryId: "earth-space",
      fallbackIcon: "flame",
      knownCuratedConceptIds: CURATED_IDS,
      exploreCategoryIds: EXPLORE_CATEGORIES,
      iconIds: ICON_IDS,
      authorRunner: mock,
    });

    expect(res.status).toBe("ready");
    expect(res.map?.concepts).toHaveLength(4);
    expect(res.conceptPacks).toHaveLength(4);
    for (const cp of res.conceptPacks) {
      expect(cp.result.status).toBe("ready");
      expect(cp.result.tier).toBe("T3");
      expect(cp.result.pack?.items).toHaveLength(12);
      expect(cp.result.pack?.explanations).toHaveLength(3);
      expect(cp.result.pack?.misconceptions).toHaveLength(3);
      // Content standard v1: two retrieval items and one challenge; no number pattern, since
      // the mock writes one only for a numeric concept (kit-checks.test.ts covers that).
      expect(cp.result.pack?.patterns).toEqual([]);
      expect(cp.result.pack?.retrieval.map((i) => i.id)).toEqual(["ret1", "ret2"]);
      expect(cp.result.pack?.challenge.map((i) => i.id)).toEqual(["chl1"]);
    }

    // Every question is solved twice: 12 fixed, 2 retrieval, 1 challenge.
    const solverCalls = mock.recordedCalls.filter((c) => c.purpose === "solve_check");
    expect(solverCalls).toHaveLength(4 * (12 + 2 + 1) * 2);
    expect(solverCalls[0]?.temperature).toBe(0.1);
    expect(solverCalls[1]?.temperature).toBe(0.5);

    for (const call of mock.recordedCalls) {
      const payload = `${call.system}\n${call.input}`;
      expect(payload).not.toMatch(/\b(usr|stu|coh|ses|att|evt|dec|wld)_[A-Za-z0-9]+/);
      expect(payload).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    }
  });

  it("marks mock output with [mock] when tagMock is true", async () => {
    const mock = new MockProvider({ tagMock: true });
    const res = await runAuthorTopicPipeline({
      mapInput: {
        gradeBand: 8,
        canonicalTitle: "Solar Power",
        curatedConceptIds: [],
        exploreCategoryIds: [...EXPLORE_CATEGORIES],
        iconIds: [...ICON_IDS],
      },
      gradeBand: 8,
      fallbackCategoryId: "how-things-work",
      fallbackIcon: "cog",
      knownCuratedConceptIds: CURATED_IDS,
      exploreCategoryIds: EXPLORE_CATEGORIES,
      iconIds: ICON_IDS,
      authorRunner: mock,
    });

    expect(res.status).toBe("ready");
    expect(res.map?.concepts[0]?.studentTitle).toContain("[mock]");
    expect(res.conceptPacks[0]?.result.pack?.explanations[0]?.body).toContain("[mock]");
  });

  it("handles gate fault fixtures (gate_blocked, gate_restricted, gate_safety, gate_homework)", async () => {
    const cases = [
      { fault: "gate_blocked", decision: "blocked", reason: "blocked_policy" },
      { fault: "gate_restricted", decision: "restricted", reason: "restricted_teacher_only" },
      { fault: "gate_safety", decision: "safety_concern", reason: "safety_self_harm" },
      { fault: "gate_homework", decision: "not_a_topic", reason: "homework" },
    ] as const;

    for (const tc of cases) {
      const mock = new MockProvider({ fault: tc.fault });
      const prompt = buildTopicGatePrompt({
        scrubbedText: "Volcanoes",
        gradeBand: "7",
        tier: "under_18",
        categories: ["science", "restricted", "blocked", "safety", "none"],
        curatedConceptIds: [],
        allowed: ["science"],
        restricted: ["politics"],
        blocked: ["weapons"],
        reasonCodes: [tc.reason],
      });
      const res = await mock.generate({
        purpose: "topic_gate",
        system: prompt.system,
        input: prompt.input,
        schema: TopicGateDecisionSchema,
        maxOutputTokens: 200,
        timeoutMs: 5000,
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.decision).toBe(tc.decision);
        expect(res.value.reason).toBe(tc.reason);
        expect(res.value.canonicalTitle).toBeNull();
      }
    }
  });

  it("rejects map_cyclic and map_too_big before calling author/solver/critic", async () => {
    for (const fault of ["map_cyclic", "map_too_big"] as const) {
      const mock = new MockProvider({ fault });
      const res = await runAuthorTopicPipeline({
        mapInput: {
          gradeBand: 6,
          canonicalTitle: "Tectonics",
          curatedConceptIds: [],
          exploreCategoryIds: [...EXPLORE_CATEGORIES],
          iconIds: [...ICON_IDS],
        },
        gradeBand: 6,
        fallbackCategoryId: "earth-space",
        fallbackIcon: "globe",
        knownCuratedConceptIds: CURATED_IDS,
        exploreCategoryIds: EXPLORE_CATEGORIES,
        iconIds: ICON_IDS,
        authorRunner: mock,
      });

      expect(res.status).toBe("rejected");
      expect(res.failureCode).toBe(fault);
      expect(mock.recordedCalls.map((c) => c.purpose)).toEqual(["topic_map"]);
    }
  });

  it("drops code-check failures before solver sees them (author_key_not_in_options, author_answer_in_stem, author_hint_gives_answer)", async () => {
    for (const fault of [
      "author_key_not_in_options",
      "author_answer_in_stem",
      "author_hint_gives_answer",
    ] as const) {
      const mock = new MockProvider({ fault });
      const res = await runPackAuthorPipeline({
        input: makeSamplePackInput(),
        authorRunner: mock,
      });

      expect(res.status).toBe("ready");
      expect(res.tier).toBe("T3");
      expect(res.pack?.items).toHaveLength(11);
      expect(res.pack?.items.some((i) => i.id === "itm1")).toBe(false);
      expect(res.traces[0]?.dropped.some((d) => d.refId === "itm1" && d.stage === "code")).toBe(
        true,
      );
      expect(res.solverAudit.some((s) => s.itemId === "itm1")).toBe(false);
    }
  });

  it("drops solver failures (solver_disagrees, solver_flags_ambiguous)", async () => {
    for (const fault of ["solver_disagrees", "solver_flags_ambiguous"] as const) {
      const mock = new MockProvider({ fault });
      const res = await runPackAuthorPipeline({
        input: makeSamplePackInput(),
        authorRunner: mock,
      });

      expect(res.status).toBe("ready");
      expect(res.tier).toBe("T3");
      expect(res.pack?.items).toHaveLength(11);
      expect(res.pack?.items.some((i) => i.id === "itm1")).toBe(false);
      expect(res.traces[0]?.dropped.some((d) => d.refId === "itm1" && d.stage === "solver")).toBe(
        true,
      );
    }
  });

  it("drops critic failures (critic_fact_risk, critic_stereotype)", async () => {
    for (const fault of ["critic_fact_risk", "critic_stereotype"] as const) {
      const mock = new MockProvider({ fault });
      const res = await runPackAuthorPipeline({
        input: makeSamplePackInput(),
        authorRunner: mock,
      });

      expect(res.status).toBe("ready");
      expect(res.tier).toBe("T3");
      expect(res.pack?.items).toHaveLength(11);
      expect(res.pack?.items.some((i) => i.id === "itm1")).toBe(false);
      expect(res.traces[0]?.dropped.some((d) => d.refId === "itm1" && d.stage === "critic")).toBe(
        true,
      );
    }
  });

  it("pack_below_minimum triggers one regenerate and rejects as T4 when persistent, or recovers when 2nd attempt succeeds", async () => {
    const persistent = new MockProvider({ fault: "pack_below_minimum" });
    const rejected = await runPackAuthorPipeline({
      input: makeSamplePackInput(),
      authorRunner: persistent,
    });
    expect(rejected.status).toBe("rejected");
    expect(rejected.tier).toBe("T4");
    expect(rejected.attempts).toBe(2);
    expect(rejected.pack).toBeNull();
    expect(persistent.recordedCalls.map((c) => c.purpose)).toEqual(["author", "author"]);

    const recover = new MockProvider({ faultSequence: ["pack_below_minimum", "valid_author"] });
    const recovered = await runPackAuthorPipeline({
      input: makeSamplePackInput(),
      authorRunner: recover,
    });
    expect(recovered.status).toBe("ready");
    expect(recovered.tier).toBe("T3");
    expect(recovered.attempts).toBe(2);
    expect(recovered.pack?.items).toHaveLength(12);
  });

  it("resolves distinct solver models from author model by default and reads author env limits", () => {
    const env = {
      AUTHOR_TIMEOUT_MS: "45000",
      EXPLORE_TOPICS_PER_STUDENT_PER_DAY: "3",
      EXPLORE_GENERATIONS_PER_DAY: "75",
    };
    const cfg = readAuthorEnv(env);
    expect(cfg.authorTimeoutMs).toBe(45000);
    expect(cfg.exploreTopicsPerStudentPerDay).toBe(3);
    expect(cfg.exploreGenerationsPerDay).toBe(75);
    expect(cfg.solverModel).not.toBe(cfg.authorModel);
    expect(resolveOpenAiModelForPurpose("solve_check", { LLM_MODEL_SOLVER: "gpt-4o" })).toBe(
      "gpt-4o",
    );
    expect(resolveGroqModelForPurpose("solve_check", {})).not.toBe(
      resolveGroqModelForPurpose("author", {}),
    );
  });
});

describe("E1.2 computed lane (§A20.14)", () => {
  const common = {
    difficulty: 1 as const,
    skill: "equal-groups",
    targets: ["GMC-1"],
    prompt: "Ravi stacks 4 tiles in each of 3 rows. How many tiles?",
    hints: ["Rows are equal.", "Count groups of 4.", "Multiply 4 by the rows."] as [
      string,
      string,
      string,
    ],
    workedExample: {
      prompt: "5 cups on 2 shelves?",
      steps: ["5 per shelf.", "5 * 2."],
      result: "10",
    },
  };
  const quantity = (over: Partial<Extract<PackItem, { kind: "quantity" }>>): PackItem => ({
    id: "q",
    kind: "quantity",
    ...common,
    value: "12",
    acceptedUnits: [],
    ...over,
  });
  const choice = (over: Partial<Extract<PackItem, { kind: "choice" }>>): PackItem => ({
    id: "c",
    kind: "choice",
    ...common,
    options: [
      { id: "a", label: "12" },
      { id: "b", label: "16" },
      { id: "c", label: "1 1/2" },
    ],
    key: "a",
    distractorMap: { b: "GMC-1", c: "careless" },
    ...over,
  });

  it("classifies computed-lane cases (rule table)", () => {
    const table: Array<[string, PackItem, "quantity" | "choice" | null]> = [
      ["plain number with expression", quantity({ expression: "4 * 3" }), "quantity"],
      [
        "number with units and expression",
        quantity({ acceptedUnits: ["tiles"], expression: "4 * 3" }),
        "quantity",
      ],
      [
        "fraction key, exact expression",
        quantity({ value: "3/4", expression: "(10 - 4) / 8" }),
        "quantity",
      ],
      [
        "decimal key equals expression exactly",
        quantity({ value: "0.3", expression: "0.1 + 0.2" }),
        "quantity",
      ],
      ["quantity without expression", quantity({}), null],
      ["quantity whose expression differs from key", quantity({ expression: "4 * 4" }), null],
      ["quantity with unparseable expression", quantity({ expression: "4 * x" }), null],
      ["numeric choice, expression equals key", choice({ expression: "4 * 3" }), "choice"],
      [
        "numeric choice, mixed-number option is the key",
        choice({ key: "c", distractorMap: { a: "GMC-1", b: "careless" }, expression: "3 / 2" }),
        "choice",
      ],
      ["numeric choice without expression", choice({}), null],
      ["numeric choice, expression equals another option", choice({ expression: "4 * 4" }), null],
      ["numeric choice, expression equals no option", choice({ expression: "4 * 5" }), null],
      [
        "numeric choice, two options equal the expression",
        choice({
          options: [
            { id: "a", label: "12" },
            { id: "b", label: "24/2" },
            { id: "c", label: "7" },
          ],
          expression: "4 * 3",
        }),
        null,
      ],
      [
        "choice with a non-numeric option",
        choice({
          options: [
            { id: "a", label: "12" },
            { id: "b", label: "twelve" },
            { id: "c", label: "7" },
          ],
          expression: "4 * 3",
        }),
        null,
      ],
    ];
    for (const [name, item, lane] of table) {
      expect(computedLaneKind(item), name).toBe(lane);
    }
  });

  it("by default the mock pack carries no expressions, so no item enters the computed lane", async () => {
    const res = await runPackAuthorPipeline({
      input: makeSamplePackInput(),
      authorRunner: new MockProvider(),
    });
    expect(res.status).toBe("ready");
    expect(res.computedLane).toEqual({});
  });

  it("computed_quantity: a plain-number item and a unit item both enter the computed lane", async () => {
    const res = await runPackAuthorPipeline({
      input: makeSamplePackInput(),
      authorRunner: new MockProvider({ fault: "computed_quantity" }),
    });
    expect(res.status).toBe("ready");
    const itm2 = res.pack?.items.find((i) => i.id === "itm2");
    expect(itm2?.kind === "quantity" && itm2.acceptedUnits).toEqual([]);
    expect(res.computedLane).toEqual({ itm2: "quantity", itm7: "quantity" });
    // Both blind solvers agreed with the key on each computed item.
    for (const id of ["itm2", "itm7"]) {
      const audit = res.solverAudit.find((a) => a.itemId === id);
      expect(audit?.call1Matched && audit.call2Matched, id).toBe(true);
    }
  });

  it("computed_choice_numeric: a numeric choice whose expression equals its key enters the computed lane", async () => {
    const res = await runPackAuthorPipeline({
      input: makeSamplePackInput(),
      authorRunner: new MockProvider({ fault: "computed_choice_numeric" }),
    });
    expect(res.status).toBe("ready");
    expect(res.pack?.items.some((i) => i.id === "itm1")).toBe(true);
    expect(res.computedLane).toEqual({ itm1: "choice" });
  });

  it("computed_choice_mismatch: an expression that picks another option drops the item and logs it", async () => {
    const res = await runPackAuthorPipeline({
      input: makeSamplePackInput(),
      authorRunner: new MockProvider({ fault: "computed_choice_mismatch" }),
    });
    expect(res.status).toBe("ready");
    expect(res.pack?.items.some((i) => i.id === "itm1")).toBe(false);
    expect(res.computedLane).toEqual({});
    expect(
      res.traces[0]?.dropped.some(
        (d) =>
          d.refId === "itm1" &&
          d.stage === "code" &&
          d.reasons.includes("choice_expression_mismatch"),
      ),
    ).toBe(true);
    // A mismatched item never reaches the solvers.
    expect(res.solverAudit.some((s) => s.itemId === "itm1")).toBe(false);
  });

  it("the author prompt asks for an expression on every numeric answer (author-1.2)", () => {
    const prompt = buildAuthorPackPrompt(makeSamplePackInput());
    expect(prompt.version).toBe("author-2.0");
    expect(prompt.system).toContain(
      'Every question whose answer is a number must carry "expression"',
    );
    expect(prompt.system).toContain('"acceptedUnits": []');
  });
});

describe("Content Standard v2 author pipeline & mock fixtures", () => {
  it("passing v2 mock fixtures for all 4 knowledgeTypes pass shared validateTopicFileV2 checks", async () => {
    for (const kt of KNOWLEDGE_TYPES) {
      const runner = createMockV2AuthorRunner({ knowledgeType: kt });
      const res = await runV2TopicAuthorPipeline({
        mapInput: {
          gradeBand: 7,
          canonicalTitle: `Mock ${kt} chapter`,
          curatedConceptIds: ["MATH-FRAC-PART-WHOLE"],
          exploreCategoryIds: [...EXPLORE_CATEGORIES],
          iconIds: [...ICON_IDS],
        },
        slug: `class-7-mock-${kt}`,
        subject: "school-maths",
        gradeBand: 7,
        fallbackCategoryId: "school-maths",
        fallbackIcon: "sparkles",
        knownCuratedConceptIds: new Set(["MATH-FRAC-PART-WHOLE"]),
        exploreCategoryIds: EXPLORE_CATEGORIES,
        iconIds: ICON_IDS,
        authorRunner: runner,
      });

      expect(res.status).toBe("ready");
      expect(res.topicFile).not.toBeNull();
      expect(res.topicFile!.concepts.length).toBe(3);
      expect(validateTopicFileV2(res.topicFile!)).toEqual([]);
      expect(res.promptVersions).toEqual({
        map: "map-2.0",
        author: "author-2.0",
        solver: "solve-2.0",
        critic: "critic-2.0",
      });
    }
  });

  it("v2 failure fixtures (model step wrong, buggy=key, too few items after drops, type mismatch) end in rejected state", async () => {
    const cases = [
      { fault: "v2_model_step_wrong" as const, expected: /MODEL_STEP_WRONG/ },
      { fault: "v2_buggy_equals_key" as const, expected: /role|items|buggy|surviving|minimum/i },
      { fault: "v2_too_few_items_after_drops" as const, expected: /solo|items|minimum|surviving/i },
      { fault: "v2_type_mismatch" as const, expected: /knowledge_type_mismatch|surviving/i },
    ];

    for (const c of cases) {
      const runner = createMockV2AuthorRunner({ knowledgeType: "procedure", fault: c.fault });
      const res = await runV2TopicAuthorPipeline({
        mapInput: {
          gradeBand: 7,
          canonicalTitle: `Fault ${c.fault}`,
          curatedConceptIds: ["MATH-FRAC-PART-WHOLE"],
          exploreCategoryIds: [...EXPLORE_CATEGORIES],
          iconIds: [...ICON_IDS],
        },
        slug: `class-7-${c.fault.replace(/_/g, "-")}`,
        subject: "school-maths",
        gradeBand: 7,
        fallbackCategoryId: "school-maths",
        fallbackIcon: "sparkles",
        knownCuratedConceptIds: new Set(["MATH-FRAC-PART-WHOLE"]),
        exploreCategoryIds: EXPLORE_CATEGORIES,
        iconIds: ICON_IDS,
        authorRunner: runner,
      });

      expect(res.status).toBe("rejected");
      expect(res.topicFile).toBeNull();
      expect(res.failureCode).toBe("v2_too_few_concepts");
      const firstConceptFailure = res.conceptResults[0]?.result.failureReason ?? "";
      expect(firstConceptFailure).toMatch(c.expected);
    }
  });
});
