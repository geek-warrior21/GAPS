import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  contentStyleIssues,
  TopicFileSchema,
  type AuthorPackInput,
  type PackAuthorOutput,
} from "@gaps/contracts";
import {
  adjacentSameForm,
  arrangeQuestions,
  checkConceptKit,
  runPackAuthorPipeline,
} from "./pipelines/author";
import { patternItem, patternSampleOutputs } from "./pipelines/pattern-item";
import { buildMockAuthorPackPayload } from "./providers/mock-author-fixtures";
import { MockProvider } from "./providers/mock";

/**
 * Content standard v1: the checks every concept kit passes, whoever wrote it. The importer runs
 * them with stages "code" (no model at all) for --checks-later, and "all" otherwise.
 */

const INPUT: AuthorPackInput = {
  gradeBand: 7,
  locale: "en-IN",
  topicTitle: "Equal groups",
  conceptKey: "c1",
  conceptTitle: "Equal groups",
  studentTitle: "Equal groups",
  objective: "I can multiply equal groups.",
  earlierConcepts: [],
};

const kit = (): PackAuthorOutput =>
  buildMockAuthorPackPayload("Topic: Equal groups\nConcept: Equal groups (objective: x)\n");

describe("checkConceptKit (content standard v1)", () => {
  it("the mock's kit passes for a long topic and concept title (welcome suggestion regression)", async () => {
    // The mock topic map names concepts "<topic> First Idea" and so on; the key idea once
    // carried the whole title and broke the reading level, failing the topic.
    const topic = "Visualizing matrices as stretching and rotating space";
    for (const suffix of ["First Idea", "Next Idea", "Examples", "Deep Check"]) {
      const title = `${topic} ${suffix}`;
      const out = await runPackAuthorPipeline({
        input: { ...INPUT, topicTitle: topic, conceptTitle: title, studentTitle: title },
        authorRunner: new MockProvider(),
      });
      expect(out.status, title).toBe("ready");
    }
  });

  it("code-only checks call no model and return the arranged kit", async () => {
    const mock = new MockProvider();
    const out = await checkConceptKit({ input: INPUT, pack: kit(), stages: "code", runner: mock });
    expect(out.ok).toBe(true);
    expect(out.dropped).toEqual([]);
    expect(mock.recordedCalls).toHaveLength(0);
    // Tiers in order, the pattern among the fixed questions, no two neighbours alike here.
    const seq = out.pack!.sequence!;
    expect(seq).toHaveLength(13);
    expect(seq).toContain("pat1");
    const questions = [
      ...out.pack!.items,
      ...out.pack!.patterns.map((p) => {
        const r = patternItem(p, 1);
        if (!r.ok) throw new Error(r.problem);
        return r.item;
      }),
    ];
    const diffs = seq.map((id) => questions.find((q) => q.id === id)!.difficulty);
    expect([...diffs].sort()).toEqual(diffs);
    expect(adjacentSameForm(questions, seq)).toEqual([]);
  });

  it("all stages: the pattern's sample is solved and checked, and it counts at once", async () => {
    const out = await checkConceptKit({
      input: INPUT,
      pack: kit(),
      stages: "all",
      runner: new MockProvider(),
    });
    expect(out.ok).toBe(true);
    expect(out.computedLane).toEqual({ pat1: "pattern" });
    expect(out.solverAudit.find((a) => a.itemId === "pat1")).toMatchObject({
      call1Matched: true,
      call2Matched: true,
    });
  });

  it("a pattern that divides by zero is dropped with the reason in plain words", async () => {
    const pack = kit();
    const broken: PackAuthorOutput = {
      ...pack,
      patterns: [
        {
          ...pack.patterns[0]!,
          variables: { rows: { min: "0", max: "9" }, per: { min: "3", max: "12" } },
          answer: { expression: "per / rows", form: "any", unit: "" },
          distractors: [],
        },
      ],
    };
    const out = await checkConceptKit({ input: INPUT, pack: broken, stages: "code" });
    const drop = out.dropped.find((d) => d.refId === "pat1");
    expect(drop?.kind).toBe("pattern");
    expect(drop?.reasons[0]).toMatch(/^pattern: the answer divides by zero/);
    expect(out.pack?.patterns ?? []).toEqual([]);
  });

  it("a pattern hint that gives the answer away is caught on its instances", async () => {
    const pack = kit();
    const leaky: PackAuthorOutput = {
      ...pack,
      patterns: [
        {
          ...pack.patterns[0]!,
          hints: [
            "Every row holds the same number.",
            "The total is {=rows * per}.",
            "Count one row, then all rows.",
          ],
        },
      ],
    };
    const out = await checkConceptKit({ input: INPUT, pack: leaky, stages: "code" });
    expect(out.dropped.find((d) => d.refId === "pat1")?.reasons).toContain("hint_gives_answer");
  });

  it("a fixed question whose hint leaks its answer is dropped before any model call", async () => {
    const pack = kit();
    const first = pack.items[0]!;
    const leaky: PackAuthorOutput = {
      ...pack,
      items: [
        {
          ...first,
          hints: [first.hints[0], "The answer is Exactly four equal quarters.", first.hints[2]],
        },
        ...pack.items.slice(1),
      ],
    };
    const mock = new MockProvider();
    const out = await checkConceptKit({ input: INPUT, pack: leaky, stages: "all", runner: mock });
    expect(out.dropped.find((d) => d.refId === first.id)).toMatchObject({
      stage: "code",
      reasons: expect.arrayContaining(["hint_gives_answer"]),
    });
    expect(out.solverAudit.some((a) => a.itemId === first.id)).toBe(false);
  });

  it("house style: banned phrases and brand names drop the piece", async () => {
    expect(contentStyleIssues("Let's dive into fractions!")).toEqual([
      { code: "banned_phrase", match: "dive into" },
      { code: "banned_phrase", match: "let's dive" },
    ]);
    expect(contentStyleIssues("Riya buys a packet of Maggi.")).toEqual([
      { code: "brand_name", match: "Maggi" },
    ]);
    // Ordinary words are not brands or stock phrases.
    expect(contentStyleIssues("An apple costs ₹12 near the Amazon basin model.")).toEqual([]);
    expect(contentStyleIssues("2 to the power of 3 is 8.")).toEqual([]);

    const pack = kit();
    const branded: PackAuthorOutput = {
      ...pack,
      explanations: pack.explanations.map((e) =>
        e.route === "everyday" ? { ...e, body: `${e.body} Delve into it with a Cadbury bar.` } : e,
      ),
    };
    const out = await checkConceptKit({ input: INPUT, pack: branded, stages: "code" });
    expect(out.dropped.find((d) => d.refId === "everyday")?.reasons).toEqual([
      "banned_phrase:delve",
      "brand_name:Cadbury",
    ]);
    // Exactly three explanations are required, so the kit fails.
    expect(out.ok).toBe(false);
    expect(out.failureReason).toBe("pack_initial_structure_or_counts_failed");
  });

  it("a key idea over its word limit fails the kit", async () => {
    const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
    const out = await checkConceptKit({
      input: INPUT,
      pack: { ...kit(), keyIdea: long },
      stages: "code",
    });
    expect(out).toMatchObject({ ok: false, failureReason: "kit_key_idea_or_hook_failed" });
    expect(out.dropped[0]?.reasons).toContain("key_idea_too_long");
  });

  it("targets must name the kit's misconceptions; a challenge must be a stretch question", async () => {
    const pack = kit();
    const out = await checkConceptKit({
      input: INPUT,
      pack: {
        ...pack,
        items: [{ ...pack.items[0]!, targets: ["GMC-9"] }, ...pack.items.slice(1)],
        challenge: [{ ...pack.challenge[0]!, difficulty: 2 }],
      },
      stages: "code",
    });
    expect(out.dropped.find((d) => d.refId === "itm1")?.reasons).toContain(
      "unknown_target_misconception",
    );
    expect(out.dropped.find((d) => d.refId === "chl1")?.reasons).toContain("challenge_not_stretch");
  });

  it("arrangement keeps tiers in order and avoids neighbours of the same form where it can", () => {
    const base = kit().items;
    const order = arrangeQuestions(base);
    expect(order).toHaveLength(base.length);
    expect(adjacentSameForm(base, order)).toEqual([]);
    // Two of a kind and nothing else: they must sit together, and that is reported.
    const pair = base.filter((i) => i.kind === "choice").slice(0, 2);
    expect(adjacentSameForm(pair, arrangeQuestions(pair))).toHaveLength(1);
  });

  it("the authoring kit's example topic passes every code check, patterns and all", async () => {
    const file = TopicFileSchema.parse(
      JSON.parse(
        fs.readFileSync(
          path.resolve(__dirname, "../../../content/catalog/examples/class-6-mensuration.json"),
          "utf8",
        ),
      ),
    );
    for (const c of file.concepts) {
      const out = await checkConceptKit({
        input: { ...INPUT, gradeBand: 6, conceptKey: c.key, objective: c.objective },
        pack: c,
        stages: "code",
      });
      expect(out.dropped, c.key).toEqual([]);
      expect(out.ok, c.key).toBe(true);
      expect(out.pack?.patterns.length, c.key).toBeGreaterThanOrEqual(5);
    }
  });

  it("the review hash's sample outputs come from seeds 1 to 5", () => {
    const samples = patternSampleOutputs(kit().patterns[0]!);
    expect(samples.map((s) => s.seed)).toEqual([1, 2, 3, 4, 5]);
    for (const s of samples) {
      const [rows, per] = /holds (\d+) rows with (\d+) mangoes/.exec(s.stem)!.slice(1).map(Number);
      expect(s.answer).toBe(String(rows! * per!));
    }
  });
});
