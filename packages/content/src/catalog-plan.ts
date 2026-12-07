import { CATEGORIES } from "./categories";

/**
 * Session 15: the premade topic catalog plan (content/catalog/plan.csv). One row per topic Gaps
 * writes once, ahead of time, and reuses for every learner. Titles are syllabus topic names only;
 * the AI writes original content (no textbook text or questions is ever copied).
 *
 * Pure (no file access): callers read the file and pass its text. Kept out of the package index
 * so the browser bundle never carries it.
 */

export const CATALOG_PLAN_COLUMNS = [
  "level",
  "subject",
  "topic_title",
  "aliases",
  "syllabus_ref",
  "priority",
  "status",
] as const;

/**
 * Session 16 (A2): an optional last column. plan (the default): Gaps builds the topic from the
 * title. curated: staff already made it in the Pilot Console (POST /api/v1/admin/catalog/courses);
 * the row names that course by its title and level, and the builder never rebuilds it.
 */
export const CATALOG_PLAN_SOURCE_COLUMN = "source" as const;
export const CATALOG_PLAN_SOURCES = ["plan", "curated"] as const;
export type CatalogPlanSource = (typeof CATALOG_PLAN_SOURCES)[number];

/** School levels a catalog topic is written for (the learner levels "6" to "12"). */
export const CATALOG_LEVELS = ["6", "7", "8", "9", "10", "11", "12"] as const;
export type CatalogLevel = (typeof CATALOG_LEVELS)[number];

/**
 * draft: written by an agent, founders to check. checked: founders checked the title and
 * reference. retired: never built or offered.
 */
export const CATALOG_PLAN_STATUSES = ["draft", "checked", "retired"] as const;
export type CatalogPlanStatus = (typeof CATALOG_PLAN_STATUSES)[number];

export interface CatalogPlanTopic {
  /** Stable id: class-<level>-<title slug>. */
  readonly slug: string;
  readonly level: CatalogLevel;
  /** A school category id (packages/content categories.ts). */
  readonly subject: string;
  readonly title: string;
  readonly aliases: readonly string[];
  readonly syllabusRef: string;
  /** 1 (build first) to 3. */
  readonly priority: 1 | 2 | 3;
  readonly status: CatalogPlanStatus;
  /** plan (built from the title) or curated (a staff-made catalog course). */
  readonly source: CatalogPlanSource;
}

export class CatalogPlanError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`content/catalog/plan.csv: ${problems.length} problem(s): ${problems.join("; ")}`);
    this.name = "CatalogPlanError";
  }
}

/** Lowercase words only, for comparing titles and aliases. */
export function normaliseTopicText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function catalogTopicSlug(level: string, title: string): string {
  return `class-${level}-${normaliseTopicText(title).replace(/ /g, "-")}`.slice(0, 80);
}

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0]!.trim() === ""));
}

const SCHOOL_SUBJECTS = new Set(CATEGORIES.filter((c) => c.group === "school").map((c) => c.id));

/**
 * Parses and validates the plan: exact header, known levels and subjects, priority 1–3, a known
 * status, and no duplicates (slug, or a title or alias that names two topics at one level).
 * Throws CatalogPlanError listing every problem.
 */
export function parseCatalogPlan(csvText: string): CatalogPlanTopic[] {
  const rows = parseCsv(csvText);
  const problems: string[] = [];
  const header = rows[0] ?? [];
  const withSource = [...CATALOG_PLAN_COLUMNS, CATALOG_PLAN_SOURCE_COLUMN].join(",");
  if (header.join(",") !== CATALOG_PLAN_COLUMNS.join(",") && header.join(",") !== withSource) {
    throw new CatalogPlanError([`header must be ${CATALOG_PLAN_COLUMNS.join(",")}`]);
  }
  const columns = header.length;
  const topics: CatalogPlanTopic[] = [];
  const slugs = new Map<string, number>();
  const names = new Map<string, { line: number; slug: string }>();
  rows.slice(1).forEach((cells, index) => {
    const line = index + 2;
    if (cells.length !== columns) {
      problems.push(`line ${line}: ${cells.length} columns, expected ${columns}`);
      return;
    }
    const [level, subject, rawTitle, rawAliases, syllabusRef, rawPriority, status, rawSource] =
      cells.map((c) => c.trim()) as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string | undefined,
      ];
    const source = rawSource === undefined || rawSource === "" ? "plan" : rawSource;
    if (!(CATALOG_PLAN_SOURCES as readonly string[]).includes(source)) {
      problems.push(`line ${line}: unknown source "${source}" (plan or curated)`);
    }
    const title = rawTitle.replace(/\s+/g, " ");
    if (!(CATALOG_LEVELS as readonly string[]).includes(level)) {
      problems.push(`line ${line}: unknown level "${level}"`);
    }
    if (!SCHOOL_SUBJECTS.has(subject)) problems.push(`line ${line}: unknown subject "${subject}"`);
    if (title.length < 2 || title.length > 120) {
      problems.push(`line ${line}: topic title must be 2–120 characters`);
    }
    const priority = Number(rawPriority);
    if (!(priority === 1 || priority === 2 || priority === 3)) {
      problems.push(`line ${line}: priority must be 1, 2 or 3`);
    }
    if (!(CATALOG_PLAN_STATUSES as readonly string[]).includes(status)) {
      problems.push(`line ${line}: unknown status "${status}"`);
    }
    const aliases = rawAliases
      .split("|")
      .map((a) => a.trim().replace(/\s+/g, " "))
      .filter((a) => a.length > 0);
    const slug = catalogTopicSlug(level, title);
    const seen = slugs.get(slug);
    if (seen) problems.push(`line ${line}: duplicate of line ${seen} (${slug})`);
    slugs.set(slug, line);
    for (const name of [title, ...aliases]) {
      const key = `${level}:${normaliseTopicText(name)}`;
      const other = names.get(key);
      if (other && other.slug !== slug) {
        problems.push(`line ${line}: "${name}" also names line ${other.line} at level ${level}`);
      }
      if (!other) names.set(key, { line, slug });
    }
    topics.push({
      slug,
      level: level as CatalogLevel,
      subject,
      title,
      aliases,
      syllabusRef,
      priority: priority as 1 | 2 | 3,
      status: status as CatalogPlanStatus,
      source: source as CatalogPlanSource,
    });
  });
  if (problems.length > 0) throw new CatalogPlanError(problems);
  return topics;
}

const ROMAN: Readonly<Record<string, number>> = {
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
};
const LEVEL_WORD = "(?:class|grade|std|standard|cl)";
const LEVEL_NUM = "(\\d{1,2}|vi{0,3}|ix|xi{0,2})(?:st|nd|rd|th)?";
const LEVEL_BEFORE = new RegExp(`\\b${LEVEL_WORD}\\s*${LEVEL_NUM}\\b`);
const LEVEL_AFTER = new RegExp(`\\b${LEVEL_NUM}\\s+${LEVEL_WORD}\\b`);

/**
 * Words that say nothing about which topic is meant: requests ("I want to learn about"), joining
 * words, syllabus and subject names. Removed from typed topics and catalog names alike.
 */
const FILLER_WORDS = new Set([
  "i",
  "want",
  "to",
  "learn",
  "learning",
  "about",
  "teach",
  "me",
  "please",
  "the",
  "a",
  "an",
  "of",
  "and",
  "in",
  "on",
  "for",
  "with",
  "chapter",
  "ch",
  "ncert",
  "cbse",
  "topic",
  "lesson",
  "notes",
  "maths",
  "math",
  "mathematics",
  "science",
]);

export interface NormalisedTopicQuery {
  /** The remaining words, lowercase, single-spaced ("" when nothing is left). */
  readonly text: string;
  /** A class named in the text ("class 7", "7th std", "grade vii"), if any. */
  readonly level: number | null;
}

/**
 * Session 15: a typed topic or a catalog name reduced for matching: lowercase words only, a class
 * hint taken out ("class 7 fractions" → "fractions", level 7), and filler words removed.
 */
export function normaliseTopicQuery(text: string): NormalisedTopicQuery {
  let words = normaliseTopicText(text);
  let level: number | null = null;
  const m = LEVEL_BEFORE.exec(words) ?? LEVEL_AFTER.exec(words);
  if (m) {
    const raw = m[1]!;
    const n = ROMAN[raw] ?? Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 12) level = n;
    words = `${words.slice(0, m.index)} ${words.slice(m.index + m[0].length)}`;
  }
  const kept = words.split(" ").filter((w) => w.length > 0 && !FILLER_WORDS.has(w));
  return { text: kept.join(" "), level };
}
