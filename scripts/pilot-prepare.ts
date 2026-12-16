/**
 * Idempotent pilot database preparation (`pnpm pilot:prepare`): removes demo-seed data
 * (DEMO7A cohort, demo teacher/staff seed accounts, demo students and their attempts/sessions,
 * and demo invites) before pilot launch, while keeping content, catalog, real staff accounts,
 * and invited pilot learners untouched.
 *
 * Refuses to run when SEED_DEMO=true, and requires `--confirm` plus the target database host
 * typed back (`--host <host>` or interactive confirmation).
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { pathToFileURL } from "node:url";
import {
  attempts,
  classWorldAssignments,
  closeSqlClients,
  cohorts,
  consentRecords,
  contentPacks,
  eq,
  flags,
  getDb,
  inArray,
  learningSessions,
  loadRootEnv,
  or,
  packItems,
  signupInvites,
  sql,
  users,
  type DbClient,
} from "../packages/db/src/index";

export const DEMO_COHORT_ID = "coh_01J00000000000000000000001";
export const DEMO_TEACHER_ID = "usr_01J00000000000000000000001";
export const DEMO_STAFF_ID = "usr_01J00000000000000000000002";
export const DEMO_STUDENT_IDS = [
  "stu_01J00000000000000000000001",
  "stu_01J00000000000000000000002",
  "stu_01J00000000000000000000003",
  "stu_01J00000000000000000000004",
  "stu_01J00000000000000000000005",
  "stu_01J00000000000000000000006",
  "stu_01J00000000000000000000007",
  "stu_01J00000000000000000000008",
  "stu_01J00000000000000000000009",
] as const;

const KNOWN_DEMO_USER_IDS = [DEMO_TEACHER_ID, DEMO_STAFF_ID, ...DEMO_STUDENT_IDS] as const;
const KNOWN_DEMO_EMAILS = ["teacher@demo.gaps", "admin@demo.gaps", "dev.busy@gaps.local"] as const;

export interface DemoDataCounts {
  readonly cohort: number;
  readonly staffAndTeacher: number;
  readonly students: number;
  readonly sessions: number;
  readonly attempts: number;
  readonly invites: number;
}

export interface PilotPrepareResult {
  readonly host: string;
  readonly removed: DemoDataCounts;
}

export function assertPilotPrepareAllowed(
  env: Record<string, string | undefined> = process.env,
): void {
  if (env.SEED_DEMO === "true") {
    throw new Error("pilot:prepare refused: SEED_DEMO=true must not be set.");
  }
}

export function extractDbHost(databaseUrl: string | undefined): string {
  if (!databaseUrl) {
    throw new Error("pilot:prepare refused: DATABASE_URL is not set.");
  }
  try {
    const u = new URL(databaseUrl);
    if (!u.hostname) throw new Error("empty host");
    return u.hostname;
  } catch {
    throw new Error("pilot:prepare refused: DATABASE_URL is invalid.");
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

async function resolveDemoIds(db: DbClient) {
  const demoUserRows = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(
      or(inArray(users.id, [...KNOWN_DEMO_USER_IDS]), inArray(users.email, [...KNOWN_DEMO_EMAILS])),
    );

  const demoUserIds = demoUserRows.map((u) => u.id);
  const demoStudentIds = demoUserRows.filter((u) => u.role === "student").map((u) => u.id);
  const demoStaffAndTeacherIds = demoUserRows.filter((u) => u.role !== "student").map((u) => u.id);

  const inviteWhere =
    demoUserIds.length > 0
      ? or(
          inArray(signupInvites.createdBy, demoUserIds),
          sql`lower(${signupInvites.label}) LIKE 'demo%'`,
        )
      : sql`lower(${signupInvites.label}) LIKE 'demo%'`;
  const inviteRows = await db
    .select({ id: signupInvites.id })
    .from(signupInvites)
    .where(inviteWhere);

  return {
    demoUserIds,
    demoStudentIds,
    demoStaffAndTeacherIds,
    demoInviteIds: inviteRows.map((r) => r.id),
  };
}

export async function inspectDemoDataCounts(db: DbClient = getDb()): Promise<DemoDataCounts> {
  const { demoStudentIds, demoStaffAndTeacherIds, demoInviteIds } = await resolveDemoIds(db);

  const [cohortRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(cohorts)
    .where(eq(cohorts.id, DEMO_COHORT_ID));

  let sessionCount = 0;
  let attemptCount = 0;
  if (demoStudentIds.length > 0) {
    const [sesRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(learningSessions)
      .where(inArray(learningSessions.studentId, demoStudentIds));
    sessionCount = sesRow?.count ?? 0;

    const [attRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(attempts)
      .where(inArray(attempts.studentId, demoStudentIds));
    attemptCount = attRow?.count ?? 0;
  }

  return {
    cohort: cohortRow?.count ?? 0,
    staffAndTeacher: demoStaffAndTeacherIds.length,
    students: demoStudentIds.length,
    sessions: sessionCount,
    attempts: attemptCount,
    invites: demoInviteIds.length,
  };
}

export async function runPilotPrepare(options: {
  readonly db?: DbClient;
  readonly env?: Record<string, string | undefined>;
  readonly confirm: boolean;
  readonly typedHost?: string;
}): Promise<PilotPrepareResult> {
  const env = options.env ?? process.env;
  assertPilotPrepareAllowed(env);
  const host = extractDbHost(env.DATABASE_URL);
  const db = options.db ?? getDb();

  const counts = await inspectDemoDataCounts(db);
  if (!options.confirm || options.typedHost?.trim() !== host) {
    throw new Error(
      `pilot:prepare requires --confirm and the target database host typed back (--host ${host}).`,
    );
  }

  await db.transaction(async (tx) => {
    const { demoUserIds, demoInviteIds } = await resolveDemoIds(tx as unknown as DbClient);

    if (demoInviteIds.length > 0) {
      await tx.delete(signupInvites).where(inArray(signupInvites.id, demoInviteIds));
    }

    await tx
      .delete(classWorldAssignments)
      .where(eq(classWorldAssignments.cohortId, DEMO_COHORT_ID));

    if (demoUserIds.length > 0) {
      await tx
        .update(contentPacks)
        .set({ reviewedBy: null })
        .where(inArray(contentPacks.reviewedBy, demoUserIds));
      await tx
        .update(packItems)
        .set({ reviewedBy: null })
        .where(inArray(packItems.reviewedBy, demoUserIds));
      await tx
        .update(flags)
        .set({ resolvedBy: null })
        .where(inArray(flags.resolvedBy, demoUserIds));
      await tx
        .update(consentRecords)
        .set({ revokedBy: null })
        .where(inArray(consentRecords.revokedBy, demoUserIds));
      await tx
        .delete(consentRecords)
        .where(
          or(
            inArray(consentRecords.studentId, demoUserIds),
            inArray(consentRecords.recordedBy, demoUserIds),
          ),
        );
      await tx.delete(users).where(inArray(users.id, demoUserIds));
    }

    await tx.update(users).set({ cohortId: null }).where(eq(users.cohortId, DEMO_COHORT_ID));
    await tx.delete(cohorts).where(eq(cohorts.id, DEMO_COHORT_ID));
  });

  return { host, removed: counts };
}

function readFlag(args: readonly string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx < 0) return undefined;
  return args[idx + 1];
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const args = process.argv.slice(2);
  const envFile = readFlag(args, "--env-file");
  if (envFile) {
    loadEnvFileIntoProcess(path.resolve(envFile));
  } else {
    loadRootEnv();
  }

  (async () => {
    assertPilotPrepareAllowed(process.env);
    const host = extractDbHost(process.env.DATABASE_URL);
    const db = getDb();
    const counts = await inspectDemoDataCounts(db);
    process.stdout.write(`Target database host: ${host}\n`);
    process.stdout.write(
      `Demo rows to remove: cohort=${counts.cohort}, staffAndTeacher=${counts.staffAndTeacher}, students=${counts.students}, sessions=${counts.sessions}, attempts=${counts.attempts}, invites=${counts.invites}\n`,
    );

    const hasConfirm = args.includes("--confirm");
    if (!hasConfirm) {
      process.stdout.write(
        `Dry check only. Re-run with: pnpm pilot:prepare --confirm --host ${host}\n`,
      );
      await closeSqlClients();
      return;
    }

    let typedHost = readFlag(args, "--host");
    if (!typedHost && process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try {
        typedHost = (await rl.question(`Type the host (${host}) to confirm removal: `)).trim();
      } finally {
        rl.close();
      }
    }

    const result = await runPilotPrepare({ db, env: process.env, confirm: true, typedHost });
    process.stdout.write(
      `pilot:prepare completed for ${result.host}: removed cohort=${result.removed.cohort}, staffAndTeacher=${result.removed.staffAndTeacher}, students=${result.removed.students}, sessions=${result.removed.sessions}, attempts=${result.removed.attempts}, invites=${result.removed.invites}.\n`,
    );
    await closeSqlClients();
  })().catch(async (err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    await closeSqlClients();
    process.exit(1);
  });
}
