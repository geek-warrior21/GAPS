import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CHAPTERS,
  CONCEPTS,
  MISCONCEPTIONS,
  SCIENCE_CHAPTERS,
  SCIENCE_CONCEPTS,
  TEMPLATES,
} from "@gaps/content";
import { isValidPrefixedId } from "@gaps/domain";
import { drizzle } from "drizzle-orm/postgres-js";
import { asc, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { backfillWorlds } from "./backfill";
import { loadRootEnv } from "./env";
import { runMigrations } from "./migrate";
import { verifyStudentReplay } from "./replay";
import { backfillGeneratedEvidenceAndReplay } from "./replay-e2";
import * as schema from "./schema";
import { seedDatabase } from "./seed";

loadRootEnv();

const BASE_DB_URL = process.env.DATABASE_URL || "postgres://gaps:gaps@localhost:5432/gaps";
const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations");

function withDbName(urlStr: string, dbName: string): string {
  const url = new URL(urlStr);
  url.pathname = `/${dbName}`;
  return url.toString();
}

async function createTempDatabase(dbName: string): Promise<string> {
  const adminSql = postgres(BASE_DB_URL, { max: 1 });
  try {
    await adminSql.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE);`);
    await adminSql.unsafe(`CREATE DATABASE "${dbName}";`);
  } finally {
    await adminSql.end();
  }
  return withDbName(BASE_DB_URL, dbName);
}

async function dropTempDatabase(dbName: string): Promise<void> {
  const adminSql = postgres(BASE_DB_URL, { max: 1 });
  try {
    await adminSql.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE);`);
  } finally {
    await adminSql.end();
  }
}

async function executeSqlStatements(sqlClient: postgres.Sql, fileName: string): Promise<void> {
  const raw = fs.readFileSync(path.join(MIGRATIONS_DIR, fileName), "utf-8");
  const statements = raw
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const stmt of statements) {
    await sqlClient.unsafe(stmt);
  }
}

// The worlds columns that exist at 0004 (later migrations add more, e.g. 0022's assignment marks);
// the snapshots below are read before those migrations run.
const worldColumns0004 = {
  id: schema.worlds.id,
  studentId: schema.worlds.studentId,
  courseId: schema.worlds.courseId,
  status: schema.worlds.status,
  origin: schema.worlds.origin,
  pinned: schema.worlds.pinned,
  focusConceptId: schema.worlds.focusConceptId,
  startConceptId: schema.worlds.startConceptId,
  quickCheckDoneAt: schema.worlds.quickCheckDoneAt,
  lastOpenedAt: schema.worlds.lastOpenedAt,
  createdAt: schema.worlds.createdAt,
};

describe("Part A Worlds migrations, seed, and idempotent backfill", () => {
  const createdDbs: string[] = [];

  afterAll(async () => {
    for (const dbName of createdDbs) {
      await dropTempDatabase(dbName);
    }
  });

  it("migrates an empty database through 0004 without seeding rows, then syncs & seeds Fractions worlds", async () => {
    const dbName = `gaps_empty_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    createdDbs.push(dbName);
    const dbUrl = await createTempDatabase(dbName);

    await runMigrations(dbUrl);

    const client = postgres(dbUrl, { max: 1 });
    const db = drizzle(client, { schema });
    try {
      expect(await db.select().from(schema.categories)).toHaveLength(0);
      expect(await db.select().from(schema.courses)).toHaveLength(0);
      expect(await db.select().from(schema.worlds)).toHaveLength(0);

      await seedDatabase(db);

      const catRows = await db.select().from(schema.categories);
      const courseRows = await db.select().from(schema.courses);
      expect(catRows.length).toBeGreaterThanOrEqual(16);
      expect(courseRows.map((c) => c.id)).toContain("MATH-FRACTIONS");
      expect(courseRows.map((c) => c.id)).toContain("SCI-ELECTRICITY");

      const meeraId = "stu_01J00000000000000000000001";
      const kabirId = "stu_01J00000000000000000000002";
      const raviId = "stu_01J00000000000000000000008";

      const [meeraWorld] = await db
        .select()
        .from(schema.worlds)
        .where(eq(schema.worlds.studentId, meeraId));
      expect(meeraWorld?.courseId).toBe("MATH-FRACTIONS");
      expect(meeraWorld?.origin).toBe("seeded");
      expect(meeraWorld?.focusConceptId).toBe("MATH-FRAC-EQUIV");
      expect(meeraWorld?.startConceptId).toBe("MATH-FRAC-PART");
      expect(isValidPrefixedId(meeraWorld!.id, "world")).toBe(true);

      const [raviWorld] = await db
        .select()
        .from(schema.worlds)
        .where(eq(schema.worlds.studentId, raviId));
      expect(raviWorld?.courseId).toBe("MATH-FRACTIONS");
      expect(raviWorld?.focusConceptId).toBe("MATH-FRAC-ADDUNLIKE");
      expect(raviWorld?.lastOpenedAt).toBeInstanceOf(Date);

      const [kabir] = await db.select().from(schema.users).where(eq(schema.users.id, kabirId));
      expect(kabir?.status).toBe("pending_consent");
      const kabirConsents = await db
        .select()
        .from(schema.consentRecords)
        .where(eq(schema.consentRecords.studentId, kabirId));
      expect(kabirConsents).toHaveLength(0);

      expect((await verifyStudentReplay(meeraId, db)).ok).toBe(true);
      expect((await verifyStudentReplay(raviId, db)).ok).toBe(true);
    } finally {
      await client.end();
    }
  });

  it("migrates a populated 0003 schema, preserves concept_beliefs identically, and backfills idempotently twice", async () => {
    const dbName = `gaps_0003_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    createdDbs.push(dbName);
    const dbUrl = await createTempDatabase(dbName);

    const client = postgres(dbUrl, { max: 1 });
    const db = drizzle(client, { schema });
    try {
      // 1. Build exact pre-Worlds 0003 schema.
      await executeSqlStatements(client, "0000_robust_zzzax.sql");
      await executeSqlStatements(client, "0001_learner_signup.sql");
      await executeSqlStatements(client, "0002_young_vulture.sql");
      await executeSqlStatements(client, "0003_wise_mimic.sql");

      // 2. Populate 0003-era tables (chapters without course_id, student_state with focus/start/quick_check).
      for (const ch of [...CHAPTERS, ...SCIENCE_CHAPTERS]) {
        await client`
          INSERT INTO chapters (id, strand, title, ord)
          VALUES (${ch.id}, ${ch.strand}, ${ch.title}, ${ch.ord})
        `;
      }
      for (const c of [...CONCEPTS, ...SCIENCE_CONCEPTS]) {
        await client`
          INSERT INTO concepts (id, chapter_id, title, student_title, description, grade_min, grade_max, topo_order)
          VALUES (${c.id}, ${c.chapterId}, ${c.title}, ${c.studentTitle}, ${c.description}, ${c.gradeMin}, ${c.gradeMax}, ${c.topoOrder})
        `;
      }
      for (const mc of MISCONCEPTIONS) {
        await client`
          INSERT INTO misconceptions (id, concept_ids, title, student_feedback, teacher_note)
          VALUES (${mc.id}, ${[...mc.conceptIds]}, ${mc.title}, ${mc.studentFeedback}, ${mc.teacherNote})
        `;
      }
      for (const t of TEMPLATES) {
        await client`
          INSERT INTO templates (id, version, concept_id, difficulty, answer_kind, review_status, content_hash)
          VALUES (${t.id}, ${t.version}, ${t.conceptId}, ${t.difficulty}, 'rational', ${t.review.status}, 'migrated_hash')
        `;
      }

      const orgId = "org_01J00000000000000000000001";
      const cohId = "coh_01J00000000000000000000001";
      const meeraId = "stu_01J00000000000000000000001";
      const raviId = "stu_01J00000000000000000000008";
      const kabirId = "stu_01J00000000000000000000002";

      await client`INSERT INTO organizations (id, name, region) VALUES (${orgId}, 'Demo School', 'delhi')`;
      await client`INSERT INTO cohorts (id, org_id, name, grade, join_code) VALUES (${cohId}, ${orgId}, '7A', 7, 'DEMO7A')`;
      await client`
        INSERT INTO users (id, role, org_id, cohort_id, display_name, username, pin_hash, status)
        VALUES
          (${meeraId}, 'student', ${orgId}, ${cohId}, 'Meera', 'meera', 'hash', 'active'),
          (${raviId}, 'student', ${orgId}, ${cohId}, 'Ravi', 'ravi', 'hash', 'active'),
          (${kabirId}, 'student', ${orgId}, ${cohId}, 'Kabir', 'kabir', 'hash', 'pending_consent')
      `;

      const meeraQcIso = "2026-11-06T09:30:00.000Z";
      const raviQcIso = "2026-11-26T09:30:00.000Z";
      const meeraQcAt = new Date(meeraQcIso);
      const raviQcAt = new Date(raviQcIso);
      await client`
        INSERT INTO student_state (student_id, state_version, focus_concept_id, start_concept_id, quick_check_done_at, learner_level, onboarded_at, sparks_total)
        VALUES
          (${meeraId}, 3, 'MATH-FRAC-EQUIV', 'MATH-FRAC-PART', ${meeraQcIso}, '7', ${meeraQcIso}, 40),
          (${raviId}, 2, 'MATH-FRAC-ADDUNLIKE', 'MATH-FRAC-PART', ${raviQcIso}, '7', ${raviQcIso}, 15),
          (${kabirId}, 0, NULL, NULL, NULL, '7', ${meeraQcIso}, 0)
      `;

      const demoAt = new Date("2026-11-20T10:00:00.000Z");
      const raviAt = new Date("2026-11-27T14:00:00.000Z");
      const demoIso = demoAt.toISOString();
      const raviIso = raviAt.toISOString();
      const meeraSes = "ses_01J00000000000000000000001";
      const raviSes = "ses_01J00000000000000000000002";
      const openSes = "ses_01J00000000000000000000003";

      await client`
        INSERT INTO learning_sessions (id, student_id, mode, focus_concept_id, status, step_seq, counters, started_at)
        VALUES
          (${meeraSes}, ${meeraId}, 'learn', 'MATH-FRAC-EQUIV', 'completed', 3, '{}'::jsonb, ${demoIso}),
          (${raviSes}, ${raviId}, 'learn', 'MATH-FRAC-ADDUNLIKE', 'completed', 4, '{}'::jsonb, ${raviIso}),
          (${openSes}, ${meeraId}, 'lesson', NULL, 'active', 1, ${JSON.stringify({
            openTopicState: {
              version: "open-topic-1.0",
              topicText: "How volcanoes erupt",
              title: "Volcanoes & Earth's crust",
              subject: "science",
              slug: "volcanoes",
              level: 7,
              learningGoal: "Understand how magma rises beneath Earth's crust.",
              steps: [],
              queue: [],
            },
          })}::jsonb, ${demoIso})
      `;

      await client`
        INSERT INTO item_instances (id, template_id, template_version, seed, concept_id, prompt, answer, hints, worked_example)
        VALUES
          ('itm_01M', 'MATH-FRAC-EQUIV/missing-numerator', 1, 1001, 'MATH-FRAC-EQUIV', '[{"t":"text","v":"1/2 = ?/6"}]'::jsonb, '{"kind":"integer","value":"3"}'::jsonb, '[]'::jsonb, '{"steps":[],"result":[]}'::jsonb),
          ('itm_02M', 'MATH-FRAC-EQUIV/missing-denominator', 1, 1002, 'MATH-FRAC-EQUIV', '[{"t":"text","v":"2/3 = 4/?"}]'::jsonb, '{"kind":"integer","value":"6"}'::jsonb, '[]'::jsonb, '{"steps":[],"result":[]}'::jsonb),
          ('itm_03M', 'MATH-FRAC-EQUIV/missing-denominator', 1, 1003, 'MATH-FRAC-EQUIV', '[{"t":"text","v":"3/4 = 9/?"}]'::jsonb, '{"kind":"integer","value":"12"}'::jsonb, '[]'::jsonb, '{"steps":[],"result":[]}'::jsonb),
          ('itm_01R', 'MATH-FRAC-ADDUNLIKE/one-multiple', 1, 2001, 'MATH-FRAC-ADDUNLIKE', '[{"t":"text","v":"1/2 + 1/4 = ?"}]'::jsonb, '{"kind":"rational","value":{"n":3,"d":4}}'::jsonb, '[]'::jsonb, '{"steps":[],"result":[]}'::jsonb),
          ('itm_02R', 'MATH-FRAC-ADDUNLIKE/add-two', 1, 2002, 'MATH-FRAC-ADDUNLIKE', '[{"t":"text","v":"1/3 + 1/4 = ?"}]'::jsonb, '{"kind":"rational","value":{"n":7,"d":12}}'::jsonb, '[]'::jsonb, '{"steps":[],"result":[]}'::jsonb)
      `;

      const demo1Iso = new Date(demoAt.getTime() + 60_000).toISOString();
      const demo2Iso = new Date(demoAt.getTime() + 120_000).toISOString();
      const ravi0Iso = new Date(raviAt.getTime() - 72 * 3600_000).toISOString();
      const ravi1Iso = new Date(raviAt.getTime() - 71 * 3600_000).toISOString();
      const ravi2Iso = new Date(raviAt.getTime() + 60_000).toISOString();

      await client`
        INSERT INTO attempts (id, session_id, student_id, client_attempt_id, step_seq, item_instance_id, concept_id, raw_answer, outcome, assistance_level, try_no, is_review, mode, created_at)
        VALUES
          ('att_m1', ${meeraSes}, ${meeraId}, 'c1', 1, 'itm_01M', 'MATH-FRAC-EQUIV', '3', 'correct', 0, 1, false, 'learn', ${demoIso}),
          ('att_m2', ${meeraSes}, ${meeraId}, 'c2', 2, 'itm_02M', 'MATH-FRAC-EQUIV', '6', 'correct', 0, 1, false, 'learn', ${demo1Iso}),
          ('att_m3', ${meeraSes}, ${meeraId}, 'c3', 3, 'itm_03M', 'MATH-FRAC-EQUIV', '12', 'correct', 0, 1, false, 'learn', ${demo2Iso}),
          ('att_r1', ${raviSes}, ${raviId}, 'r1', 1, 'itm_01R', 'MATH-FRAC-ADDUNLIKE', '2/6', 'incorrect', 0, 1, false, 'learn', ${ravi0Iso}),
          ('att_r2', ${raviSes}, ${raviId}, 'r2', 2, 'itm_02R', 'MATH-FRAC-ADDUNLIKE', '2/7', 'incorrect', 0, 1, false, 'learn', ${ravi1Iso}),
          ('att_r3', ${raviSes}, ${raviId}, 'r3', 3, 'itm_01R', 'MATH-FRAC-ADDUNLIKE', '3/4', 'correct', 0, 1, false, 'learn', ${raviIso}),
          ('att_r4', ${raviSes}, ${raviId}, 'r4', 4, 'itm_02R', 'MATH-FRAC-ADDUNLIKE', '7/12', 'correct', 0, 1, false, 'learn', ${ravi2Iso})
      `;

      await client`
        INSERT INTO concept_beliefs (student_id, concept_id, status, estimate, reliability, independent_n, independent_correct_n, demonstrated_at, first_needs_support_at, last_evidence_at, active_misconception_ids, policy_version, version)
        VALUES
          (${meeraId}, 'MATH-FRAC-EQUIV', 'demonstrated', 0.8500, 'supported', 3, 3, ${demo2Iso}, NULL, ${demo2Iso}, '{}', 'rules-1.0', 3),
          (${raviId}, 'MATH-FRAC-ADDUNLIKE', 'developing', 0.5000, 'supported', 4, 2, NULL, ${ravi1Iso}, ${ravi2Iso}, '{}', 'rules-1.0', 4)
      `;

      await client`
        INSERT INTO boss_battles (id, student_id, chapter_id, session_id, item_ids, correct_n, status)
        VALUES ('bos_01MIG0000000000000000001', ${meeraId}, 'A', ${meeraSes}, ARRAY['itm_01M'], 7, 'defeated')
      `;

      await client`
        INSERT INTO quests (id, student_id, quest_date, slots, status)
        VALUES ('qst_01MIG0000000000000000001', ${meeraId}, '2026-11-29', '[{"slotId":"s1","kind":"practice","conceptId":"MATH-FRAC-EQUIV","completed":false}]'::jsonb, 'in_progress')
      `;

      const beliefsBefore = await client`
        SELECT student_id, concept_id, status, estimate, reliability, independent_n, independent_correct_n, demonstrated_at, retained_at, first_needs_support_at, last_evidence_at, active_misconception_ids, policy_version, version
        FROM concept_beliefs
        ORDER BY student_id, concept_id
      `;

      // 3. Apply migration 0004 and run backfillWorlds TWICE.
      await executeSqlStatements(client, "0004_worlds_catalog_model.sql");

      const firstRun = await backfillWorlds(db);
      expect(firstRun.generatedCoursesCreated).toBe(1);
      expect(firstRun.worldsCreated).toBe(1); // Meera's GEN-VOLCANOES world (Fractions worlds preserved by 0004!)
      expect(firstRun.attemptsLinked).toBe(7);
      expect(firstRun.bossesLinked).toBe(1);
      expect(firstRun.questsUpdated).toBe(1);

      const snapshotAfterFirst = {
        courses: await db.select().from(schema.courses).orderBy(asc(schema.courses.id)),
        worlds: await db
          .select(worldColumns0004)
          .from(schema.worlds)
          .orderBy(asc(schema.worlds.id)),
        sessions: await db
          .select({ id: schema.learningSessions.id, worldId: schema.learningSessions.worldId })
          .from(schema.learningSessions)
          .orderBy(asc(schema.learningSessions.id)),
        attempts: await db
          .select({ id: schema.attempts.id, worldId: schema.attempts.worldId })
          .from(schema.attempts)
          .orderBy(asc(schema.attempts.id)),
        bosses: await db.select().from(schema.bossBattles).orderBy(asc(schema.bossBattles.id)),
        quests: await db.select().from(schema.quests).orderBy(asc(schema.quests.id)),
      };

      const secondRun = await backfillWorlds(db);
      expect(secondRun).toEqual({
        generatedCoursesCreated: 0,
        worldsCreated: 0,
        sessionsLinked: 0,
        attemptsLinked: 0,
        bossesLinked: 0,
        questsUpdated: 0,
      });

      const snapshotAfterSecond = {
        courses: await db.select().from(schema.courses).orderBy(asc(schema.courses.id)),
        worlds: await db
          .select(worldColumns0004)
          .from(schema.worlds)
          .orderBy(asc(schema.worlds.id)),
        sessions: await db
          .select({ id: schema.learningSessions.id, worldId: schema.learningSessions.worldId })
          .from(schema.learningSessions)
          .orderBy(asc(schema.learningSessions.id)),
        attempts: await db
          .select({ id: schema.attempts.id, worldId: schema.attempts.worldId })
          .from(schema.attempts)
          .orderBy(asc(schema.attempts.id)),
        bosses: await db.select().from(schema.bossBattles).orderBy(asc(schema.bossBattles.id)),
        quests: await db.select().from(schema.quests).orderBy(asc(schema.quests.id)),
      };
      expect(snapshotAfterSecond).toEqual(snapshotAfterFirst);

      // 4. Concept beliefs must be identical and replay must still match 100%.
      const beliefsAfter = await client`
        SELECT student_id, concept_id, status, estimate, reliability, independent_n, independent_correct_n, demonstrated_at, retained_at, first_needs_support_at, last_evidence_at, active_misconception_ids, policy_version, version
        FROM concept_beliefs
        ORDER BY student_id, concept_id
      `;
      expect(beliefsAfter).toEqual(beliefsBefore);
      // Replay needs explicit evidence grades (founder decision D-I1), which arrive with 0005.
      // Apply the later migrations and the same D-I1 audit `pnpm db:migrate` runs, then replay.
      for (const file of [
        "0005_intel_runtime.sql",
        "0006_author_packs.sql",
        "0007_evidence_grade_not_null.sql",
        "0008_staff_totp.sql",
        "0009_class_memberships.sql",
        "0010_needs_teacher_flag_once.sql",
        "0011_membership_source_no_staff_added.sql",
        "0012_pack_item_trust.sql",
        "0013_dispute_status.sql",
        "0014_class_item_approvals.sql",
        "0015_llm_calls_created_at.sql",
        "0016_ai_budget_months.sql",
        "0017_llm_calls_finish_reason.sql",
        "0018_topic_tiers.sql",
        "0019_guardrails.sql",
        "0020_cohort_catalog_only.sql",
        "0021_self_serve_deletion.sql",
        "0022_class_world_assignments.sql",
        "0023_solve_chat.sql",
      ]) {
        await executeSqlStatements(client, file);
      }
      await backfillGeneratedEvidenceAndReplay(db, () => undefined);
      expect(await verifyStudentReplay(meeraId, db)).toMatchObject({ ok: true, mismatches: [] });
      expect(await verifyStudentReplay(raviId, db)).toMatchObject({ ok: true, mismatches: [] });

      // 5. Verify Meera's & Ravi's worlds, generated course, boss unit_id, and quest slot worldId.
      const meeraWorlds = snapshotAfterSecond.worlds.filter((w) => w.studentId === meeraId);
      const meeraFrac = meeraWorlds.find((w) => w.courseId === "MATH-FRACTIONS");
      const meeraVolcano = meeraWorlds.find((w) => w.courseId === "GEN-VOLCANOES");
      expect(meeraFrac?.focusConceptId).toBe("MATH-FRAC-EQUIV");
      expect(meeraFrac?.startConceptId).toBe("MATH-FRAC-PART");
      expect(meeraFrac?.quickCheckDoneAt?.toISOString()).toBe(meeraQcAt.toISOString());
      expect(meeraFrac?.lastOpenedAt?.toISOString()).toBe(
        new Date(demoAt.getTime() + 120_000).toISOString(),
      );
      expect(isValidPrefixedId(meeraFrac!.id, "world")).toBe(true);
      expect(meeraVolcano?.origin).toBe("migrated");

      const volcanoCourse = snapshotAfterSecond.courses.find((c) => c.id === "GEN-VOLCANOES");
      expect(volcanoCourse?.kind).toBe("generated");
      expect(volcanoCourse?.categoryId).toBe("school-science");
      expect(volcanoCourse?.icon).toBe("flask");

      const raviWorlds = snapshotAfterSecond.worlds.filter((w) => w.studentId === raviId);
      expect(raviWorlds).toHaveLength(1);
      expect(raviWorlds[0]?.focusConceptId).toBe("MATH-FRAC-ADDUNLIKE");
      expect(raviWorlds[0]?.quickCheckDoneAt?.toISOString()).toBe(raviQcAt.toISOString());
      expect(raviWorlds[0]?.lastOpenedAt?.toISOString()).toBe(
        new Date(raviAt.getTime() + 60_000).toISOString(),
      );

      expect(snapshotAfterSecond.bosses[0]?.unitId).toBe("A");
      expect(snapshotAfterSecond.bosses[0]?.worldId).toBe(meeraFrac?.id);

      const slots = snapshotAfterSecond.quests[0]?.slots as Array<{ worldId?: string }>;
      expect(slots[0]?.worldId).toBe(meeraFrac?.id);
    } finally {
      await client.end();
    }
  });
});
