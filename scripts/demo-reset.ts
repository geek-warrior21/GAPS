/**
 * Idempotent demo reset (`pnpm demo:reset`): re-seeds the demo school and DEMO7A class only,
 * loads the committed premade library topics, and writes the demo credentials sheet to the
 * gitignored file `docs/DEMO_ACCOUNTS.local.md`.
 *
 * Refuses to run unless `SEED_DEMO=true`. Never touches other cohorts or schools, and never
 * prints `DATABASE_URL` or any secret.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  catalogTopics,
  classWorldAssignments,
  closeSqlClients,
  contentReviews,
  DEMO_ADMIN_TOTP_SECRET,
  eq,
  getDb,
  inArray,
  loadRootEnv,
  seedDatabase,
} from "../packages/db/src/index";
import { seedDemoCatalog } from "./seed-demo-catalog";

const DEMO_COHORT_ID = "coh_01J00000000000000000000001";
const ROOT = path.resolve(import.meta.dirname, "..");

export const DEMO_APPROVED_SLUGS = [
  "class-7-physical-and-chemical-changes",
  "class-7-heat",
  "class-7-motion-and-time",
  "class-7-our-solar-system",
  "class-7-money-basics-budgets-and-saving",
] as const;

export const DEMO_REVIEWER = "agent-check (founders delegated, 14 Dec 2026)";
export const DEMO_TOPIC_REVIEW_STATUS = "needs_changes" as const;
export const DEMO_TOPIC_REVIEW_NOTE =
  "agent-check only, 15 Dec demo; needs founder read and v2 upgrade";
const DEMO_REVIEWED_AT = new Date("2026-12-16T00:00:00Z");

export function assertDemoResetAllowed(
  env: Record<string, string | undefined> = process.env,
): void {
  if (env.SEED_DEMO !== "true") {
    throw new Error("demo:reset refused: set SEED_DEMO=true (demo instance only).");
  }
}

function loadEnvFileIntoProcess(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined || process.env[key] === "") {
      process.env[key] = val;
    }
  }
}

function describeTargetDb(urlStr: string | undefined): string {
  if (!urlStr) return "(missing DATABASE_URL)";
  try {
    const u = new URL(urlStr);
    const dbName = u.pathname.replace(/^\//, "") || "postgres";
    return `${u.hostname}:${u.port || "5432"}/${dbName}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

export function formatDemoAccountsMarkdown(targetDbLabel: string): string {
  return [
    "# Gaps Demo Accounts (local only — gitignored)",
    "",
    `Target database: \`${targetDbLabel}\``,
    "",
    "## School & Class",
    "- School: Delhi Public Model School",
    "- Class: **7A** (join code: `DEMO7A`, grade 7)",
    "",
    "## Staff & Teacher (`/staff-login`)",
    "- **Teacher:** `teacher@demo.gaps` / `TeacherDemo2026!`",
    `- **Staff Admin:** \`admin@demo.gaps\` / \`AdminDemo2026!\` (dev TOTP secret: \`${DEMO_ADMIN_TOTP_SECRET}\`)`,
    "",
    "## Students (`/login` — class code `DEMO7A`)",
    "| Username | PIN | Demo state |",
    "|---|---|---|",
    "| `ravi` | `222222` | Heat in progress (conduction demonstrated, convection started); Fractions comeback |",
    "| `meera` | `333333` | Physical and Chemical Changes done; Our Solar System (beyond school, hidden from teacher); Fractions |",
    "| `asha` | `111111` | Cold start (active, no catalog worlds yet) |",
    "| `kabir` | `444444` | Pending consent |",
    "| `aarav` | `121212` | Active (Fractions) |",
    "| `ananya` | `555555` | Active (Fractions) |",
    "| `rohan` | `777777` | Active (Fractions) |",
    "| `priya` | `888888` | Active (Fractions) |",
    "",
  ].join("\n");
}

export async function runDemoReset(envFile?: string): Promise<void> {
  if (envFile) {
    loadEnvFileIntoProcess(path.resolve(envFile));
  } else {
    const demoLocal = path.join(ROOT, ".env.demo.local");
    if (fs.existsSync(demoLocal)) {
      loadEnvFileIntoProcess(demoLocal);
    } else {
      loadRootEnv();
    }
  }

  assertDemoResetAllowed(process.env);

  const targetLabel = describeTargetDb(process.env.DATABASE_URL);
  process.stdout.write(`demo:reset target: ${targetLabel}\n`);

  const db = getDb();
  // Remove any teacher-assigned worlds on DEMO7A from an earlier rehearsal (never touches other cohorts).
  await db.delete(classWorldAssignments).where(eq(classWorldAssignments.cohortId, DEMO_COHORT_ID));

  await seedDatabase(db);
  await seedDemoCatalog(db);

  // Mark the 5 demo catalog topics unapproved ("needs_changes") until founders review and
  // upgrade them to Content Standard v2. Production (CONTENT_SERVE_DRAFTS=false) stops serving
  // them; dev and test still serve drafts.
  const builtRows = await db
    .select({ slug: catalogTopics.slug, contentHash: catalogTopics.contentHash })
    .from(catalogTopics)
    .where(inArray(catalogTopics.slug, [...DEMO_APPROVED_SLUGS]));
  let markedDraftCount = 0;
  for (const row of builtRows) {
    if (!row.contentHash) continue;
    await db
      .insert(contentReviews)
      .values({
        kind: "catalog_topic",
        contentId: row.slug,
        contentHash: row.contentHash,
        status: DEMO_TOPIC_REVIEW_STATUS,
        note: DEMO_TOPIC_REVIEW_NOTE,
        reviewedBy: DEMO_REVIEWER,
        reviewedAt: DEMO_REVIEWED_AT,
      })
      .onConflictDoUpdate({
        target: [contentReviews.kind, contentReviews.contentId, contentReviews.contentHash],
        set: {
          status: DEMO_TOPIC_REVIEW_STATUS,
          note: DEMO_TOPIC_REVIEW_NOTE,
          reviewedBy: DEMO_REVIEWER,
          reviewedAt: DEMO_REVIEWED_AT,
        },
      });
    markedDraftCount += 1;
  }
  process.stdout.write(
    `demo:reset marked ${markedDraftCount} demo catalog topics ${DEMO_TOPIC_REVIEW_STATUS} (${DEMO_TOPIC_REVIEW_NOTE}).\n`,
  );

  const md = formatDemoAccountsMarkdown(targetLabel);
  const outPath = path.join(ROOT, "docs/DEMO_ACCOUNTS.local.md");
  fs.writeFileSync(outPath, md, "utf8");

  process.stdout.write("\n" + md + "\n");
  process.stdout.write(`Wrote gitignored credentials sheet to docs/DEMO_ACCOUNTS.local.md\n`);
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const flagIdx = process.argv.indexOf("--env-file");
  const envFile = flagIdx >= 0 ? process.argv[flagIdx + 1] : undefined;
  runDemoReset(envFile)
    .then(async () => {
      await closeSqlClients();
    })
    .catch(async (err) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      await closeSqlClients();
      process.exit(1);
    });
}
