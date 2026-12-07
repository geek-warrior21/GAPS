import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { MockProvider } from "../../packages/ai/src/index";
import {
  and,
  catalogTopics,
  contentPacks,
  courses,
  eq,
  getDb,
  inArray,
  packItemTrustEvents,
  packItems,
} from "../../packages/db/src/index";
import {
  catalogTopicFilePath,
  catalogTopicsDir,
  parseCatalogTopicFile,
} from "../../apps/web/server/catalog/files";
import { catalogCourseId, syncCatalog } from "../../apps/web/server/catalog/store";
import {
  CATALOG_PLAN_HEADER,
  deleteCatalogRows,
  makeCatalogDir,
} from "../../apps/web/test/catalog";
import { catalogDryRun, readCatalogBudgetInr, runCatalogBuild, type CatalogCaller } from "./build";

const db = getDb();
// A fake month far from real time, so this month's spend is only what these tests record.
const NOW = new Date("2031-05-10T06:00:00Z");
const ENV = { LLM_PROVIDER: "mock" };
const TITLES = ["Zq Catalog Alpha", "Zq Catalog Beta", "Zq Catalog Gamma"] as const;
const SLUGS = TITLES.map((t) => `class-7-${t.toLowerCase().replace(/ /g, "-")}`);
const COURSES = SLUGS.map(catalogCourseId);
const PLAN = `${CATALOG_PLAN_HEADER}\n${TITLES.map(
  (t, i) => `7,school-maths,${t},,test ref,${i + 1},draft`,
).join("\n")}\n`;
const dirs: string[] = [];
const topicsOf = (dir: string) => path.join(dir, "topics");

/** A mock caller that writes no llm_calls rows and costs `perCall` micro-INR per call. */
function mockCaller(perCall = 1_000, provider = new MockProvider()) {
  let spent = 0;
  const calls: string[] = [];
  const caller: CatalogCaller = {
    providerName: "mock",
    async generate(req) {
      calls.push(req.purpose);
      spent += perCall;
      return provider.generate(req);
    },
    moderate: (text) => provider.moderate(text),
    spentMicroInr: () => spent,
  };
  return { caller, calls };
}

async function fresh(): Promise<string> {
  await deleteCatalogRows(db, SLUGS, COURSES);
  const dir = makeCatalogDir(PLAN);
  dirs.push(dir);
  return dir;
}

const rowsOf = () =>
  db
    .select()
    .from(catalogTopics)
    .where(inArray(catalogTopics.slug, SLUGS))
    .orderBy(catalogTopics.slug);

afterAll(async () => {
  await deleteCatalogRows(db, SLUGS, COURSES);
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

describe("catalog:build (Session 15)", () => {
  it("mock-provider builds write to topics-mock, never the committed topics", () => {
    expect(catalogTopicsDir("/x/content/catalog", "mock")).toBe("/x/content/catalog/topics-mock");
    expect(catalogTopicsDir("/x/content/catalog", "isoquant")).toBe("/x/content/catalog/topics");
  });

  it("CATALOG_BUDGET_INR defaults to ₹1,500", () => {
    expect(readCatalogBudgetInr({})).toBe(1500);
    expect(readCatalogBudgetInr({ CATALOG_BUDGET_INR: "250" })).toBe(250);
    expect(readCatalogBudgetInr({ CATALOG_BUDGET_INR: "-1" })).toBe(1500);
  });

  it("--dry-run prices each topic from the cost table, totals them, and calls no model", async () => {
    const dir = await fresh();
    const lines: string[] = [];
    // Even with a real provider configured, nothing is sent anywhere.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { rows, totalMicroInr } = await catalogDryRun({
      dir,
      topicsDir: topicsOf(dir),
      env: {
        LLM_PROVIDER: "isoquant",
        ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
        ISOQUANT_API_KEY: "test-placeholder-not-a-key",
      },
      print: (l) => lines.push(l),
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.built).toBe(false);
      // The measured mix priced worst case: several rupees, never zero.
      expect(r.worstMicroInr).toBeGreaterThan(1_000_000);
    }
    expect(totalMicroInr).toBe(rows.reduce((a, r) => a + r.worstMicroInr, 0));
    expect(lines.at(-1)).toMatch(/To build: 3 of 3 topics; worst case ₹[\d.]+ in total/);
    // The dry run touches no database row.
    expect(await rowsOf()).toEqual([]);
  });

  it("builds planned topics into files, loads them, and builds each topic only once", async () => {
    const dir = await fresh();
    const { caller, calls } = mockCaller();
    const lines: string[] = [];
    const summary = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      now: () => NOW,
      print: (l) => lines.push(l),
      makeCaller: () => caller,
      estimate: async () => 5_000_000,
    });
    expect(summary.built).toEqual(SLUGS);
    expect(summary.stoppedBy).toBe("done");
    // No topic gate: plan titles are syllabus names.
    expect(calls).not.toContain("topic_gate");
    expect(calls).toContain("topic_map");
    expect(calls).toContain("solve_check");
    expect(calls).toContain("critic");
    expect(lines.some((l) => /kept \d+ questions \(\d+ computed\)/.test(l))).toBe(true);

    const rows = await rowsOf();
    for (const [i, row] of rows.entries()) {
      expect(row.buildStatus).toBe("built");
      expect(row.courseId).toBe(COURSES[i]);
      expect(row.buildCostMicroInr).toBeGreaterThan(0);
      const file = parseCatalogTopicFile(
        fs.readFileSync(catalogTopicFilePath(topicsOf(dir), row.slug), "utf8"),
        row.slug,
      );
      expect(file.contentHash).toBe(row.contentHash);
      expect(file.provider).toBe("mock");
      expect(file.promptVersions.author).toBeTruthy();
      expect(file.result.conceptPacks.length).toBeGreaterThan(0);
    }
    const [course] = await db.select().from(courses).where(eq(courses.id, COURSES[0]!));
    expect(course?.status).toBe("ready");
    expect(course?.categoryId).toBe("school-maths");
    expect(course?.title).toBe("Zq Catalog Alpha (Class 7)");

    // Run again: nothing to build, no call.
    const again = mockCaller();
    const second = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      now: () => NOW,
      print: () => {},
      makeCaller: () => again.caller,
      estimate: async () => 5_000_000,
    });
    expect(second.built).toEqual([]);
    expect(second.loadedFromFile).toEqual([]);
    expect(again.calls).toEqual([]);
  });

  it("--limit N builds at most N; a crash mid-topic resumes; a lost database reloads from files", async () => {
    const dir = await fresh();
    const one = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    expect(one.built).toEqual([SLUGS[0]]);
    expect(one.stoppedBy).toBe("limit");

    // A crash while building leaves "building" and no file: the next run builds it.
    await db
      .update(catalogTopics)
      .set({ buildStatus: "building" })
      .where(eq(catalogTopics.slug, SLUGS[1]!));
    const rest = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    expect(rest.built).toEqual([SLUGS[1], SLUGS[2]]);

    // A database without the rows (a fresh one) loads the files and builds nothing.
    await deleteCatalogRows(db, SLUGS, COURSES);
    const none = mockCaller();
    const reload = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      now: () => NOW,
      print: () => {},
      makeCaller: () => none.caller,
      estimate: async () => 5_000_000,
    });
    expect(reload.loadedFromFile).toEqual(SLUGS);
    expect(reload.built).toEqual([]);
    expect(none.calls).toEqual([]);
    expect((await rowsOf()).every((r) => r.buildStatus === "built")).toBe(true);
  });

  it("stops cleanly before a topic whose worst case would pass CATALOG_BUDGET_INR", async () => {
    const dir = await fresh();
    const { caller, calls } = mockCaller();
    const lines: string[] = [];
    const summary = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: { ...ENV, CATALOG_BUDGET_INR: "10" },
      now: () => NOW,
      print: (l) => lines.push(l),
      makeCaller: () => caller,
      estimate: async () => 11_000_000,
    });
    expect(summary.stoppedBy).toBe("catalog_budget");
    expect(summary.built).toEqual([]);
    expect(calls).toEqual([]);
    expect((await rowsOf()).map((r) => r.buildStatus)).toEqual(["planned", "planned", "planned"]);
    expect(lines.some((l) => l.startsWith("STOP:") && l.includes("CATALOG_BUDGET_INR"))).toBe(true);
  });

  it("stops before a topic that would pass the monthly AI budget", async () => {
    const dir = await fresh();
    const { caller, calls } = mockCaller();
    const summary = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: { ...ENV, AI_MONTHLY_BUDGET_INR: "3" },
      now: () => NOW,
      print: () => {},
      makeCaller: () => caller,
      estimate: async () => 5_000_000,
    });
    expect(summary.stoppedBy).toBe("monthly_budget");
    expect(calls).toEqual([]);
  });

  it("refuses a call past the catalog cap mid-topic: the topic is planned again and its spend counts", async () => {
    const dir = await fresh();
    // ₹1 cap; each call costs ₹0.30, and the estimate (wrongly) said ₹0.50.
    const { caller, calls } = mockCaller(300_000);
    const summary = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: { ...ENV, CATALOG_BUDGET_INR: "1" },
      now: () => NOW,
      print: () => {},
      makeCaller: () => caller,
      estimate: async () => 500_000,
    });
    expect(summary.stoppedBy).toBe("catalog_budget");
    expect(calls.length).toBe(4);
    const [first] = await rowsOf();
    expect(first?.slug).toBe(SLUGS[0]);
    expect(first?.buildStatus).toBe("planned");
    expect(first?.buildCostMicroInr).toBe(1_200_000);
    expect(fs.existsSync(catalogTopicFilePath(topicsOf(dir), SLUGS[0]!))).toBe(false);
  });

  it("a rejected topic is failed with its reason; --retry-failed builds it again", async () => {
    const dir = await fresh();
    const broken = mockCaller(1_000, new MockProvider({ fault: "error" }));
    const summary = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => broken.caller,
      estimate: async () => 5_000_000,
    });
    expect(summary.failed).toEqual([SLUGS[0]]);
    const [failed] = await rowsOf();
    expect(failed?.buildStatus).toBe("failed");
    expect(failed?.buildError).toBeTruthy();

    // Without --retry-failed the failed topic is skipped.
    const skip = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    expect(skip.built).toEqual([SLUGS[1]]);
    const retry = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      retryFailed: true,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    expect(retry.built).toEqual([SLUGS[0], SLUGS[2]]);
  });
});

describe("catalog files: export and load (Session 15)", () => {
  it("a changed file is new content: new item ids, old items retired, trust starts again", async () => {
    const dir = await fresh();
    await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    const courseId = COURSES[0]!;
    const oldItems = await db
      .select({ id: packItems.id })
      .from(packItems)
      .innerJoin(contentPacks, eq(contentPacks.id, packItems.packId))
      .where(eq(contentPacks.courseId, courseId));
    expect(oldItems.length).toBeGreaterThan(0);

    // Edit one question's prompt in the file (a staff fix): a new hash.
    const filePath = catalogTopicFilePath(topicsOf(dir), SLUGS[0]!);
    const file = JSON.parse(fs.readFileSync(filePath, "utf8"));
    // On disk a catalog file is a topic file (content standard v1).
    const item = file.concepts[0].items[0];
    item.prompt = `${item.prompt} (edited)`;
    fs.writeFileSync(filePath, JSON.stringify(file));

    const out = await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    expect(out.loadedFromFile).toEqual([SLUGS[0]]);
    const [row] = await rowsOf();
    expect(row?.contentHash).not.toBe(file.contentHash);

    const active = await db
      .select({ id: packItems.id, trust: packItems.trustStatus, status: packItems.status })
      .from(packItems)
      .innerJoin(contentPacks, eq(contentPacks.id, packItems.packId))
      .where(and(eq(contentPacks.courseId, courseId), eq(packItems.status, "active")));
    expect(active.length).toBe(oldItems.length);
    expect(active.some((a) => oldItems.some((o) => o.id === a.id))).toBe(false);
    expect(active.every((a) => a.trust === "practice" || a.trust === "computed")).toBe(true);
    const retired = await db
      .select({ reason: packItemTrustEvents.reason })
      .from(packItemTrustEvents)
      .where(
        and(
          inArray(
            packItemTrustEvents.packItemId,
            oldItems.map((o) => o.id),
          ),
          eq(packItemTrustEvents.reason, "catalog_replaced"),
        ),
      );
    expect(retired).toHaveLength(oldItems.length);
  });

  it("the same file loads with the same ids in any database", async () => {
    const dir = await fresh();
    await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    const idsOf = async () =>
      (
        await db
          .select({ id: packItems.id })
          .from(packItems)
          .innerJoin(contentPacks, eq(contentPacks.id, packItems.packId))
          .where(eq(contentPacks.courseId, COURSES[0]!))
      )
        .map((r) => r.id)
        .sort();
    const before = await idsOf();
    await deleteCatalogRows(db, SLUGS, COURSES);
    await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    expect(await idsOf()).toEqual(before);
  });

  it("ops:migrate loads a file without regenerating, then skips it while its hash is unchanged", async () => {
    const dir = await fresh();
    await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    const file = {
      ...parseCatalogTopicFile(
        fs.readFileSync(catalogTopicFilePath(topicsOf(dir), SLUGS[0]!), "utf8"),
        "x",
      ),
      provider: "isoquant",
    };
    // Another database: none of the rows.
    await deleteCatalogRows(db, SLUGS, COURSES);
    expect(await syncCatalog(db, dir, [file], NOW)).toEqual({
      planned: 3,
      loaded: 1,
      replaced: 0,
      unchanged: 0,
    });
    const [course] = await db.select().from(courses).where(eq(courses.id, COURSES[0]!));
    expect(course?.status).toBe("ready");
    expect(await syncCatalog(db, dir, [file], NOW)).toEqual({
      planned: 3,
      loaded: 0,
      replaced: 0,
      unchanged: 1,
    });
  });

  it("ops:migrate refuses a mock-built file", async () => {
    const dir = await fresh();
    await runCatalogBuild(db, {
      dir,
      topicsDir: topicsOf(dir),
      env: ENV,
      limit: 1,
      now: () => NOW,
      print: () => {},
      makeCaller: () => mockCaller().caller,
      estimate: async () => 5_000_000,
    });
    const file = parseCatalogTopicFile(
      fs.readFileSync(catalogTopicFilePath(topicsOf(dir), SLUGS[0]!), "utf8"),
      "x",
    );
    await expect(syncCatalog(db, dir, [file], NOW)).rejects.toThrow(/mock provider/);
  });
});
