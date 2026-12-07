import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  MockProvider,
  patternItem,
  type GenerateRequest,
  type GenerateResult,
} from "../../packages/ai/src/index";
import type { PackItem, TopicFile } from "../../packages/contracts/src/index";
import {
  catalogTopics,
  courses,
  eq,
  getDb,
  packItems,
  contentPacks,
} from "../../packages/db/src/index";
import {
  CATALOG_PLAN_HEADER,
  deleteCatalogRows,
  makeCatalogDir,
} from "../../apps/web/test/catalog";
import { catalogCourseId } from "../../apps/web/server/catalog/store";
import { matchTypedTopic } from "../../apps/web/server/catalog/match";
import type { CatalogCaller } from "./build";
import { catalogInboxDir, catalogQueueDir, importTopicFiles, type ImportReport } from "./import";

/**
 * Session 16 (Part C): `pnpm catalog:import`, the gate for topic files written outside the API
 * pipeline. No real model is called: the model checks run on a test caller (the mock provider for
 * moderation and the critic; blind-solver answers read from the file's own keys, so the test
 * controls which questions pass).
 */

const db = getDb();
const ROOT = path.resolve(__dirname, "../..");
const EXAMPLE = path.join(ROOT, "content/catalog/examples/class-6-mensuration.json");
// Made-up words, so no other test's catalog rows match.
const TITLE = "Zqv Mensuration";
const SLUG = "class-6-zqv-mensuration";
const COURSE = catalogCourseId(SLUG);
const PLAN = `${CATALOG_PLAN_HEADER},source\n6,school-maths,${TITLE},,staff example,1,draft,plan\n`;
const NOW = new Date("2026-12-07T10:00:00.000Z");
const dirs: string[] = [];

function exampleFile(): TopicFile {
  const raw = JSON.parse(fs.readFileSync(EXAMPLE, "utf8")) as TopicFile;
  return { ...raw, slug: SLUG, title: TITLE };
}

/** The answer a careful solver gives: the key of the item (or of a pattern's sample). */
function answersOf(file: TopicFile): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const answer = (item: PackItem): unknown => {
    switch (item.kind) {
      case "choice":
      case "multi_select":
      case "order":
      case "match":
        return item.key;
      case "quantity":
        return item.value;
      case "cloze":
        return item.blanks.map((b) => b[0]);
    }
  };
  for (const c of file.concepts) {
    for (const item of [...c.items, ...c.retrieval, ...c.challenge]) out.set(item.id, answer(item));
    for (const p of c.patterns) {
      const sample = patternItem(p, 1);
      if (sample.ok) out.set(p.id, answer(sample.item));
    }
  }
  return out;
}

function testCaller(file: TopicFile, wrong: ReadonlySet<string> = new Set()) {
  const provider = new MockProvider();
  const answers = answersOf(file);
  const calls: string[] = [];
  let spent = 0;
  const caller: CatalogCaller = {
    providerName: "mock",
    async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
      calls.push(req.purpose);
      spent += 1_000;
      if (req.purpose === "solve_check") {
        const id = /^Question \(([^)]+)\)/m.exec(req.input)?.[1] ?? "";
        const value = wrong.has(id) ? "not this" : answers.get(id);
        return {
          ok: true,
          value: { answer: value, ambiguous: false, issue: null } as T,
          usage: { inTok: 10, outTok: 10 },
        };
      }
      return provider.generate(req);
    },
    moderate: (text) => provider.moderate(text),
    spentMicroInr: () => spent,
  };
  return { caller, calls };
}

function setup(file: TopicFile | string, name = `${SLUG}.json`) {
  const dir = makeCatalogDir(PLAN);
  dirs.push(dir);
  const inbox = catalogInboxDir(dir);
  fs.mkdirSync(inbox, { recursive: true });
  const filePath = path.join(inbox, name);
  fs.writeFileSync(filePath, typeof file === "string" ? file : JSON.stringify(file, null, 2));
  return { dir, filePath, topicsDir: path.join(dir, "topics") };
}

const ENV = { LLM_PROVIDER: "mock", CATALOG_BUDGET_INR: "100" };
const lines: string[] = [];
const options = (dir: string, topicsDir: string, extra: Record<string, unknown> = {}) => ({
  dir,
  topicsDir,
  env: ENV,
  print: (l: string) => lines.push(l),
  now: () => NOW,
  estimate: async () => 1_000_000,
  ...extra,
});

const offeredTo15 = () =>
  matchTypedTopic(db, {
    text: "class 6 zqv mensuration",
    learnerLevel: 6,
    tier: "under_18",
    reviewedOnly: false,
  });

beforeEach(async () => {
  lines.length = 0;
  await deleteCatalogRows(db, [SLUG], [COURSE]);
});

afterAll(async () => {
  await deleteCatalogRows(db, [SLUG], [COURSE]);
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

describe("catalog:import (Session 16)", () => {
  it("a schema-invalid file is rejected with readable errors and stays in the inbox", async () => {
    const file = exampleFile() as unknown as Record<string, unknown>;
    const concepts = file.concepts as Array<Record<string, unknown>>;
    delete concepts[0]!.hook;
    (concepts[1]!.items as Array<Record<string, unknown>>)[0]!.difficulty = 4;
    const { dir, filePath, topicsDir } = setup(file as unknown as TopicFile);
    const [report] = await importTopicFiles(null, [filePath], {
      ...options(dir, topicsDir),
      checksLater: true,
    });
    expect(report).toMatchObject({ outcome: "rejected", slug: null });
    expect(report!.errors).toEqual([
      'concept 1 ("perimeter") → "hook" is missing.',
      'concept 2 ("area") → question 1 ("a-units") → "difficulty" must be one of 1, 2, 3.',
    ]);
    expect(lines).toContain('  - concept 1 ("perimeter") → "hook" is missing.');
    expect(fs.existsSync(filePath)).toBe(true);
    // Not JSON at all: one plain line.
    const bad = setup("{ not json", "broken.json");
    const [broken] = await importTopicFiles(null, [bad.filePath], {
      ...options(bad.dir, bad.topicsDir),
      checksLater: true,
    });
    expect(broken!.errors[0]).toMatch(/^The file is not valid JSON: /);
  });

  it("the slug and title must be the plan's", async () => {
    const { dir, filePath, topicsDir } = setup({ ...exampleFile(), title: "Mensuration basics" });
    const [report] = await importTopicFiles(null, [filePath], {
      ...options(dir, topicsDir),
      checksLater: true,
    });
    expect(report!.errors).toEqual([`The title must be exactly "${TITLE}" (the plan's title).`]);
    const other = setup({ ...exampleFile(), slug: "class-6-zqv-nowhere" });
    const [missing] = await importTopicFiles(null, [other.filePath], {
      ...options(other.dir, other.topicsDir),
      checksLater: true,
    });
    expect(missing!.errors[0]).toBe(
      'The slug "class-6-zqv-nowhere" is not a topic in plan.csv. Use the plan\'s slug: class-<level>-<title words>.',
    );
  });

  it("a hint that leaks its answer, and a pattern that divides by zero, are rejected with reasons", async () => {
    const file = exampleFile();
    const c1 = file.concepts[0]!;
    const leaky = c1.items.find((i) => i.id === "p1-triangle")!;
    const broken: TopicFile = {
      ...file,
      concepts: [
        {
          ...c1,
          items: c1.items.map((i) =>
            i.id === leaky.id
              ? { ...i, hints: [i.hints[0], "The perimeter equals 18 here.", i.hints[2]] }
              : i,
          ),
          patterns: c1.patterns.map((p) =>
            p.id === "p1-pat-missing"
              ? {
                  ...p,
                  variables: { l: { min: "0", max: "30" }, b: { min: "2", max: "20" } },
                  answer: {
                    ...p.answer,
                    expression: "(2 * (l + b)) / l - 2",
                    form: "any" as const,
                  },
                  constraints: [],
                }
              : p,
          ),
        },
        ...file.concepts.slice(1),
      ],
    };
    const { dir, filePath, topicsDir } = setup(broken);
    const [report] = await importTopicFiles(null, [filePath], {
      ...options(dir, topicsDir),
      checksLater: true,
    });
    // Both pieces are listed with their reasons; the rest of the topic still passes.
    expect(report!.outcome).toBe("queued");
    expect(report!.dropped).toEqual([
      expect.stringMatching(
        /^Concept "perimeter": pattern "p1-pat-missing" failed the code check: pattern: the answer divides by zero \(or cannot be worked out\) for b=\d+, l=0[;.]/,
      ),
      'Concept "perimeter": question "p1-triangle" failed the code check: hint_gives_answer.',
    ]);
  });

  it("a kit that loses too much is rejected as a whole, in plain words", async () => {
    const file = exampleFile();
    const c2 = file.concepts[1]!;
    const thin: TopicFile = {
      ...file,
      concepts: [file.concepts[0]!, { ...c2, retrieval: [] }, file.concepts[2]!],
    };
    const { dir, filePath, topicsDir } = setup(thin);
    const [report] = await importTopicFiles(null, [filePath], {
      ...options(dir, topicsDir),
      checksLater: true,
    });
    expect(report!.outcome).toBe("rejected");
    expect(report!.errors).toEqual([
      'Concept "area": the kit does not have the required pieces (2–5 misconceptions, exactly 3 explanations, 10–14 questions with at least 3 per tier, 2–3 retrieval questions, 1–2 challenges).',
    ]);
  });

  it("a valid file imports with its checks queued, and is never served before they pass", async () => {
    const { dir, filePath, topicsDir } = setup(exampleFile());
    const [queued] = await importTopicFiles(null, [filePath], {
      ...options(dir, topicsDir),
      checksLater: true,
    });
    expect(queued).toMatchObject({ outcome: "queued", slug: SLUG, dropped: [] });
    const queuedPath = path.join(catalogQueueDir(dir), `${SLUG}.json`);
    expect(fs.existsSync(filePath)).toBe(false);
    const waiting = JSON.parse(fs.readFileSync(queuedPath, "utf8")) as TopicFile;
    expect(waiting.checks?.status).toBe("queued");

    // Queued: nothing in the database, nothing offered, no catalog file.
    expect(await db.select().from(courses).where(eq(courses.id, COURSE))).toEqual([]);
    expect(await offeredTo15()).toEqual([]);
    expect(fs.existsSync(path.join(topicsDir, `${SLUG}.json`))).toBe(false);

    // The owed checks (both blind solvers and the critic) run; then it is loaded and offered.
    const { caller, calls } = testCaller(exampleFile());
    const [accepted] = await importTopicFiles(db, [queuedPath], {
      ...options(dir, topicsDir),
      makeCaller: () => caller,
    });
    expect(accepted).toMatchObject({ outcome: "accepted", slug: SLUG, dropped: [] });
    expect(calls.filter((c) => c === "solve_check")).toHaveLength(
      exampleFile().concepts.reduce(
        (a, c) =>
          a + 2 * (c.items.length + c.patterns.length + c.retrieval.length + c.challenge.length),
        0,
      ),
    );
    expect(calls.filter((c) => c === "critic")).toHaveLength(3);
    expect(fs.existsSync(queuedPath)).toBe(false);
    const written = JSON.parse(
      fs.readFileSync(path.join(topicsDir, `${SLUG}.json`), "utf8"),
    ) as TopicFile;
    expect(written.checks?.status).toBe("passed");
    expect(written.provenance.authorSource).toBe("staff");

    const [row] = await db.select().from(catalogTopics).where(eq(catalogTopics.slug, SLUG));
    expect(row).toMatchObject({
      buildStatus: "built",
      courseId: COURSE,
      contentHash: written.contentHash,
    });
    expect(row!.buildCostMicroInr).toBeGreaterThan(0);
    expect((await offeredTo15())[0]).toMatchObject({ courseId: COURSE });

    // AI-made: patterns and computed answers count at once; everything else starts in practice.
    const items = await db
      .select({
        ref: packItems.itemRefId,
        trust: packItems.trustStatus,
        pattern: packItems.pattern,
      })
      .from(packItems)
      .innerJoin(contentPacks, eq(contentPacks.id, packItems.packId))
      .where(eq(contentPacks.courseId, COURSE));
    for (const i of items) {
      if (i.pattern) expect(i.trust, i.ref).toBe("computed");
    }
    expect(items.find((i) => i.ref === "p1-meaning")?.trust).toBe("practice");
    // Under-13s see it only after staff review (A3).
    expect(
      await matchTypedTopic(db, {
        text: "class 6 zqv mensuration",
        learnerLevel: null,
        tier: "under_18",
        reviewedOnly: true,
      }),
    ).toEqual([]);
  });

  it("questions the blind solvers get wrong are dropped and listed; the file is accepted without them", async () => {
    const { dir, filePath, topicsDir } = setup(exampleFile());
    const { caller } = testCaller(exampleFile(), new Set(["p1-joined"]));
    const [report] = await importTopicFiles(db, [filePath], {
      ...options(dir, topicsDir),
      makeCaller: () => caller,
    });
    expect(report!.outcome).toBe("accepted");
    expect(report!.dropped).toEqual([
      'Concept "perimeter": question "p1-joined" failed the solver check: solver_disagrees_or_wrong.',
    ]);
    const written = JSON.parse(
      fs.readFileSync(path.join(topicsDir, `${SLUG}.json`), "utf8"),
    ) as TopicFile;
    expect(written.concepts[0]!.items.map((i) => i.id)).not.toContain("p1-joined");
  });

  it("the budget: a file whose checks could pass CATALOG_BUDGET_INR is not checked", async () => {
    const { dir, filePath, topicsDir } = setup(exampleFile());
    const { caller, calls } = testCaller(exampleFile());
    const [report] = await importTopicFiles(db, [filePath], {
      ...options(dir, topicsDir),
      makeCaller: () => caller,
      estimate: async () => 200_000_000,
    });
    expect(report!.outcome).toBe("stopped");
    expect(report!.errors[0]).toMatch(/CATALOG_BUDGET_INR ₹100\.00\. Nothing was checked\.$/);
    expect(calls).toEqual([]);
    expect(fs.existsSync(filePath)).toBe(true);
    expect(await offeredTo15()).toEqual([]);
  });
});

export type { ImportReport };
