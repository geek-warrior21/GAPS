import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@gaps/ai";
import {
  and,
  chapters,
  concepts,
  contentPacks,
  eq,
  getDb,
  getItemInstance,
  inArray,
  itemInstances,
  jobs,
  packItems,
  packItemTrustEvents,
  packMisconceptions,
} from "@gaps/db";
import { deleteCatalogRows } from "../test/catalog";
import { courseContentHash } from "./catalog/curated";
import { createStaffCatalogCourses, runPendingAuthorTopicJobForCourse } from "./intel/author";
import { createStepFromItem } from "./session/engine";
import { withSessionItemSeed } from "./session/item-rng";

/**
 * Session 16 (content standard v1): a concept kit is stored whole (key idea, hook, refutations,
 * diagnostic questions, roles, skills, targets), and a number pattern is one row whose instances
 * are made at serve time from the pattern plus a seed, with the answer computed by code, so it
 * counts at once (computed lane, C1 = D) and its trust stays with the pattern's row.
 */

const db = getDb();
// The mock writes a number pattern for a numeric concept ("multiplication").
const TITLE = "Zqx Multiplication Crates";
let courseId = "";

beforeAll(async () => {
  const made = await createStaffCatalogCourses(db, { titles: [TITLE], gradeBand: 6 });
  courseId = made.jobs[0]!.courseId;
  expect(await runPendingAuthorTopicJobForCourse(db, courseId, new MockProvider())).toBe(true);
});

afterAll(async () => {
  const { ids } = await conceptRows();
  if (ids.length > 0) await db.delete(itemInstances).where(inArray(itemInstances.conceptId, ids));
  await db.delete(jobs).where(eq(jobs.dedupeKey, `author:${courseId}`));
  await deleteCatalogRows(db, [], [courseId]);
});

/** The choices of the item a step shows (found anywhere in the step payload). */
function findChoices(node: unknown): { id: string; label: unknown }[] {
  if (!node || typeof node !== "object") return [];
  const rec = node as Record<string, unknown>;
  if (Array.isArray(rec.choices)) return rec.choices as { id: string; label: unknown }[];
  for (const v of Object.values(rec)) {
    const found = findChoices(v);
    if (found.length > 0) return found;
  }
  return [];
}

async function conceptRows() {
  const cs = await db
    .select({ id: concepts.id })
    .from(concepts)
    .innerJoin(chapters, eq(chapters.id, concepts.chapterId))
    .where(eq(chapters.courseId, courseId));
  const ids = cs.map((c) => c.id);
  const packs = await db.select().from(contentPacks).where(inArray(contentPacks.conceptId, ids));
  const items = await db.select().from(packItems).where(inArray(packItems.conceptId, ids));
  return { ids, packs, items };
}

describe("content standard v1: stored kits and number patterns", () => {
  it("stores the whole kit: key idea, hook, refutations, diagnostics, roles, skills and targets", async () => {
    const { packs, items } = await conceptRows();
    expect(packs.length).toBeGreaterThan(0);
    const pack = packs[0]!;
    const kit = pack.kit as { keyIdea: string; hook: string; sequence: string[] };
    expect(kit.keyIdea.length).toBeGreaterThan(0);
    expect(kit.hook.length).toBeGreaterThan(0);
    expect(kit.sequence).toContain("pat1");

    const own = items.filter((i) => i.packId === pack.id);
    const roles = (role: string) => own.filter((i) => i.role === role).map((i) => i.itemRefId);
    expect(roles("retrieval").sort()).toEqual(["ret1", "ret2"]);
    expect(roles("challenge")).toEqual(["chl1"]);
    expect(roles("question")).toContain("pat1");
    for (const i of own) expect(i.skill).toMatch(/^mock-/);
    expect(own.find((i) => i.itemRefId === "pat1")?.targets).toEqual(["GMC-1", "GMC-3"]);

    const mcs = await db
      .select()
      .from(packMisconceptions)
      .where(eq(packMisconceptions.packId, pack.id));
    expect(mcs.map((m) => [m.code, m.diagnosticItemRef])).toEqual(
      expect.arrayContaining([
        ["GMC-1", "itm1"],
        ["GMC-3", "pat1"],
      ]),
    );
    for (const m of mcs) expect(m.refutation?.length).toBeGreaterThan(0);
  });

  it("a pattern is born computed; each serve is a fresh instance whose answer code computed", async () => {
    const { items } = await conceptRows();
    const pattern = items.find((i) => i.itemRefId === "pat1")!;
    expect(pattern.pattern).toMatchObject({ answer: { expression: "rows * per" } });
    expect(pattern.trustStatus).toBe("computed");
    const [born] = await db
      .select()
      .from(packItemTrustEvents)
      .where(
        and(
          eq(packItemTrustEvents.packItemId, pattern.id),
          eq(packItemTrustEvents.reason, "computed_lane"),
        ),
      );
    expect(born?.stats).toMatchObject({ lane: "pattern", expression: "rows * per" });

    const seen = new Set<number>();
    for (const sessionSeed of [11, 22, 33, 44]) {
      const step = await withSessionItemSeed(sessionSeed, () =>
        createStepFromItem(db, pattern.conceptId, 1, `pack:${pattern.id}`, "learn"),
      );
      const inst = await getItemInstance(db, step.itemInstanceId);
      expect(inst?.packItemId).toBe(pattern.id);
      expect(inst?.seed).not.toBe(1);
      seen.add(inst!.seed);
      const text = JSON.stringify(inst!.prompt);
      const [rows, per] = /holds (\d+) rows with (\d+) mangoes/.exec(text)!.slice(1).map(Number);
      const key = inst!.answer as { kind: string; key: string };
      expect(key.kind).toBe("choice");
      // The key option shows the product code computed for this instance's numbers.
      const choices = findChoices(step.step);
      const keyLabel = choices.find((c) => c.id === key.key)?.label;
      expect(keyLabel).toEqual([{ t: "text", v: String(rows! * per!) }]);
      // The expression stays on the server.
      expect(JSON.stringify(step.step)).not.toContain("rows * per");
      const misconceptionAnswers = inst!.misconceptionAnswers as Record<string, string>;
      expect(Object.values(misconceptionAnswers).sort()).toEqual(["GMC-1", "GMC-3"]);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("the retrieval and challenge beats draw the kit's retrieval and challenge questions", async () => {
    const { items } = await conceptRows();
    const conceptId = items.find((i) => i.role === "retrieval")!.conceptId;
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const role of ["retrieval", "challenge"] as const) {
      for (const seed of [5, 6, 7]) {
        const step = await withSessionItemSeed(seed, () =>
          createStepFromItem(
            db,
            conceptId,
            2,
            undefined,
            "learn",
            undefined,
            undefined,
            [],
            undefined,
            role,
          ),
        );
        const inst = await getItemInstance(db, step.itemInstanceId);
        expect(byId.get(inst!.packItemId!)?.role, role).toBe(role);
      }
    }
    // Ordinary practice draws the kit's questions (fixed and patterns), not its retrieval items.
    for (const seed of [8, 9, 10]) {
      const step = await withSessionItemSeed(seed, () =>
        createStepFromItem(db, conceptId, 3, undefined, "learn", 1),
      );
      const inst = await getItemInstance(db, step.itemInstanceId);
      expect(byId.get(inst!.packItemId!)?.role).toBe("question");
    }
  });

  it("the curated-course hash covers the kit: it is stable, and changes when a refutation changes", async () => {
    const before = await courseContentHash(db, courseId);
    expect(await courseContentHash(db, courseId)).toBe(before);
    const { packs } = await conceptRows();
    const [mc] = await db
      .select()
      .from(packMisconceptions)
      .where(eq(packMisconceptions.packId, packs[0]!.id))
      .limit(1);
    try {
      await db
        .update(packMisconceptions)
        .set({ refutation: `${mc!.refutation} (edited)` })
        .where(eq(packMisconceptions.id, mc!.id));
      expect(await courseContentHash(db, courseId)).not.toBe(before);
    } finally {
      await db
        .update(packMisconceptions)
        .set({ refutation: mc!.refutation })
        .where(eq(packMisconceptions.id, mc!.id));
    }
  });
});
