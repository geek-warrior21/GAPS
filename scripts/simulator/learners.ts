import {
  cohorts,
  consentRecords,
  createOrUnarchiveWorld,
  eq,
  inArray,
  organizations,
  sql,
  studentState,
  users,
  type DbClient,
} from "../../packages/db/src/index";
import type { LearnerKind } from "./violations";

/**
 * Synthetic learners for the simulator. Names, emails and ids carry a run tag so cleanup removes
 * exactly what this run made. Nothing here is a real person.
 */

/** A seeded staff user (records organiser consent for class learners). */
export const STAFF_ID = "usr_01J00000000000000000000002";

export interface SimLearner {
  readonly id: string;
  readonly kind: LearnerKind;
  readonly displayName: string;
  readonly email: string;
  /** Curated or generated worlds this learner has, in order. */
  readonly worldIds: string[];
  readonly courseIds: string[];
}

export interface SimClasses {
  readonly orgId: string;
  /** One class per intel mode, AI on, so each class learner sees its arm's mode. */
  readonly cohortByMode: Readonly<Record<"off" | "shadow" | "on", string>>;
}

const LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ";

/** Letters only: a long digit run in an id would trip the snapshot's phone-number guard. */
export function letterTag(n: number): string {
  let out = "";
  let v = Math.max(0, Math.trunc(n));
  for (let i = 0; i < 6; i++) {
    out += LETTERS[v % LETTERS.length];
    v = Math.floor(v / LETTERS.length);
  }
  return out;
}

export async function createSimClasses(db: DbClient, runTag: string): Promise<SimClasses> {
  const orgId = `org_sim_${runTag}`;
  await db
    .insert(organizations)
    .values({ id: orgId, name: `Simulator school ${runTag}`, region: "IN" });
  const cohortByMode = { off: "", shadow: "", on: "" } as Record<"off" | "shadow" | "on", string>;
  for (const mode of ["off", "shadow", "on"] as const) {
    const id = `coh_sim_${runTag}_${mode}`;
    await db.insert(cohorts).values({
      id,
      orgId,
      name: `Simulator ${mode}`,
      grade: 7,
      joinCode: `SIM${runTag}${mode}`.toUpperCase().slice(0, 16),
      aiEnabled: true,
      solveEnabled: true,
      intelMode: mode,
    });
    cohortByMode[mode] = id;
  }
  return { orgId, cohortByMode };
}

export async function createLearner(
  db: DbClient,
  params: {
    readonly runTag: string;
    readonly seq: number;
    readonly kind: LearnerKind;
    readonly intelMode: "off" | "shadow" | "on";
    readonly classes: SimClasses;
    readonly courseIds: readonly string[];
  },
): Promise<SimLearner> {
  const t = `${params.runTag}${letterTag(params.seq)}`;
  const id = `stu_sim_${t}`;
  const displayName = `Sim ${t}`;
  const email = `sim.${t.toLowerCase()}@example.test`;
  const year = new Date().getUTCFullYear();
  const age =
    params.kind === "child_no_class"
      ? 12
      : params.kind === "adult"
        ? 24
        : params.kind === "class"
          ? 12
          : 15;
  const isClass = params.kind === "class";
  await db.insert(users).values({
    id,
    role: "student",
    displayName,
    email,
    passwordHash: "unused",
    status: "active",
    // Born in January: the age is exact from February to December (no ambiguous birth month).
    birthYear: year - age,
    birthMonth: 1,
    ...(isClass
      ? { orgId: params.classes.orgId, cohortId: params.classes.cohortByMode[params.intelMode] }
      : {}),
  });
  await db
    .insert(studentState)
    .values({ studentId: id, stateVersion: 0, sparksTotal: 0, onboardedAt: new Date() });
  // Class learners: organiser-recorded consent (the class runs AI). Teens and adults: their own,
  // AI help and AI lesson planning on. Under-13s without a class cannot consent to AI; they only
  // have core learning.
  const scopes =
    params.kind === "child_no_class"
      ? (["core_learning"] as const)
      : (["core_learning", "ai_free_text", "ai_personalization"] as const);
  for (const scope of scopes) {
    await db.insert(consentRecords).values({
      id: `con_sim_${t}_${scope}`.slice(0, 48),
      studentId: id,
      scope,
      method: isClass ? "school_paper" : "self_online",
      evidenceRef: isClass ? "SIMULATOR" : "ai-notice-v1+policy:open",
      recordedBy: isClass ? STAFF_ID : id,
      grantedAt: new Date(),
    });
  }
  const worldIds: string[] = [];
  for (const [i, courseId] of params.courseIds.entries()) {
    const worldId = `wld_sim_${t}_${i}`;
    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId: id,
      courseId,
      origin: "seeded",
      lastOpenedAt: new Date(Date.now() - i * 1000),
    });
    worldIds.push(worldId);
  }
  return { id, kind: params.kind, displayName, email, worldIds, courseIds: [...params.courseIds] };
}

/** Removes every row this run created (users cascade to their sessions, attempts and plans). */
export async function cleanupRun(
  db: DbClient,
  runTag: string,
  learnerIds: readonly string[],
): Promise<void> {
  for (let i = 0; i < learnerIds.length; i += 200) {
    const chunk = learnerIds.slice(i, i + 200);
    await db.execute(
      sql`DELETE FROM jobs WHERE payload->>'studentId' IN (${sql.join(
        chunk.map((c) => sql`${c}`),
        sql`, `,
      )})`,
    );
    await db.delete(users).where(inArray(users.id, chunk));
  }
  await db.delete(cohorts).where(eq(cohorts.orgId, `org_sim_${runTag}`));
  await db.delete(organizations).where(eq(organizations.id, `org_sim_${runTag}`));
}

/** Every simulator row left by earlier `--keep` or interrupted runs: learners, then classes. */
export async function purgeSimLearners(db: DbClient): Promise<number> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.id} LIKE ${"stu_sim_%"}`);
  const orgs = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(sql`${organizations.id} LIKE ${"org_sim_%"}`);
  await cleanupRun(
    db,
    "__none__",
    rows.map((r) => r.id),
  );
  for (const o of orgs) {
    await cleanupRun(db, o.id.slice("org_sim_".length), []);
  }
  return rows.length;
}
