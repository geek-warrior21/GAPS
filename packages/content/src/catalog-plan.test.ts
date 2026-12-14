import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CatalogPlanError,
  catalogTopicSlug,
  normaliseTopicQuery,
  normaliseTopicText,
  parseCatalogPlan,
  parseCsv,
} from "./catalog-plan";

const HEADER = "level,subject,topic_title,aliases,syllabus_ref,priority,status";
const PLAN_FILE = path.resolve(import.meta.dirname, "../../../content/catalog/plan.csv");

function problemsOf(csv: string): readonly string[] {
  try {
    parseCatalogPlan(csv);
    return [];
  } catch (err) {
    return err instanceof CatalogPlanError ? err.problems : [String(err)];
  }
}

describe("catalog plan (Session 15)", () => {
  it("the committed plan is valid: Class 6–10 Maths and Science, chapter level, all drafts", () => {
    const topics = parseCatalogPlan(readFileSync(PLAN_FILE, "utf8"));
    expect(topics.length).toBeGreaterThanOrEqual(140);
    expect(topics.length).toBeLessThanOrEqual(150);
    expect(new Set(topics.map((t) => t.level))).toEqual(new Set(["6", "7", "8", "9", "10"]));
    expect(new Set(topics.map((t) => t.subject))).toEqual(
      new Set(["school-maths", "school-science", "space", "money-basics"]),
    );
    expect(topics.every((t) => t.status === "draft")).toBe(true);
    expect(new Set(topics.map((t) => t.slug)).size).toBe(topics.length);
  });

  it("parses quoted fields, aliases and the slug", () => {
    const [topic] = parseCatalogPlan(
      `${HEADER}\n7,school-science,"Acids, Bases and Salts",indicators|neutralisation,"CBSE NCERT ch 4",1,draft\n`,
    );
    expect(topic).toEqual({
      slug: "class-7-acids-bases-and-salts",
      level: "7",
      subject: "school-science",
      title: "Acids, Bases and Salts",
      aliases: ["indicators", "neutralisation"],
      syllabusRef: "CBSE NCERT ch 4",
      priority: 1,
      status: "draft",
      // Session 16 (A2): with no source column, a row is built from its title.
      source: "plan",
    });
    expect(parseCsv('a,"b ""c""",d\r\n')).toEqual([["a", 'b "c"', "d"]]);
    expect(normaliseTopicText("Newton’s  Laws: of Motion!")).toBe("newtons laws of motion");
    expect(catalogTopicSlug("10", "How do Organisms Reproduce?")).toBe(
      "class-10-how-do-organisms-reproduce",
    );
  });

  it("refuses a bad header, unknown levels and subjects, bad priorities and statuses", () => {
    expect(problemsOf("level,subject\n")).toEqual([`header must be ${HEADER}`]);
    expect(problemsOf(`${HEADER}\n13,school-maths,Sets,,ref,1,draft\n`)).toEqual([
      'line 2: unknown level "13"',
    ]);
    expect(problemsOf(`${HEADER}\n7,school-art,Sets,,ref,1,draft\n`)).toEqual([
      'line 2: unknown subject "school-art"',
    ]);
    expect(problemsOf(`${HEADER}\n7,school-maths,Sets,,ref,4,maybe\n`)).toEqual([
      "line 2: priority must be 1, 2 or 3",
      'line 2: unknown status "maybe"',
    ]);
    expect(problemsOf(`${HEADER}\n7,school-maths,Sets,ref,1,draft\n`)).toEqual([
      "line 2: 6 columns, expected 7",
    ]);
  });

  it("refuses duplicates: the same topic twice, or a title or alias naming two topics at one level", () => {
    expect(
      problemsOf(
        `${HEADER}\n7,school-maths,Integers,,a,1,draft\n7,school-maths,integers,,b,1,draft\n`,
      ),
    ).toEqual(["line 3: duplicate of line 2 (class-7-integers)"]);
    expect(
      problemsOf(
        `${HEADER}\n7,school-maths,Integers,negative numbers,a,1,draft\n7,school-maths,Negative Numbers,,b,1,draft\n`,
      ),
    ).toEqual(['line 3: "Negative Numbers" also names line 2 at level 7']);
    // The same title at another level is a different topic.
    expect(
      problemsOf(
        `${HEADER}\n7,school-maths,Integers,,a,1,draft\n6,school-maths,Integers,,b,1,draft\n`,
      ),
    ).toEqual([]);
  });
});

describe("typed topic normalisation (Session 15)", () => {
  it.each([
    ["class 7 fractions", "fractions", 7],
    ["Fractions (Class 7)", "fractions", 7],
    ["I want to learn about the Fractions!", "fractions", null],
    ["7th std maths integers", "integers", 7],
    ["grade VII acids, bases and salts", "acids bases salts", 7],
    ["Acids, Bases and Salts", "acids bases salts", null],
    ["Newton’s laws of motion class 9", "newtons laws motion", 9],
    ["class", "class", null],
    ["light", "light", null],
  ])("%s", (input, text, level) => {
    expect(normaliseTopicQuery(input)).toEqual({ text, level });
  });
});
