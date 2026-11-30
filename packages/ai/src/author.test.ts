import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type AuthorPackInput,
  AuthorPackInputSchema,
  type AuthorTopicMapInput,
  AuthorTopicMapInputSchema,
  type BlindSolverInput,
  BlindSolverInputSchema,
  type CriticInput,
  CriticInputSchema,
  formatGradeBandForPrompt,
} from "@gaps/contracts";
import {
  MockProvider,
  TopicGateDecisionSchema,
  buildAuthorPackPrompt,
  buildBlindSolverPrompt,
  buildCriticPrompt,
  buildTopicGatePrompt,
  buildTopicMapPrompt,
  readAuthorEnv,
  resolveGroqModelForPurpose,
  resolveOpenAiModelForPurpose,
  runAuthorTopicPipeline,
  runPackAuthorPipeline,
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

    const criticPack = {
      misconceptions: [
        { id: "GMC-1", title: "T", studentFeedback: "Note.", teacherNote: "Watch." },
        { id: "GMC-2", title: "T2", studentFeedback: "Note2.", teacherNote: "Watch2." },
      ],
      explanations: [{ route: "everyday" as const, body: "Short." }],
      items: [],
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
    }

    const solverCalls = mock.recordedCalls.filter((c) => c.purpose === "solve_check");
    expect(solverCalls).toHaveLength(4 * 12 * 2);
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
