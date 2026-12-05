import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterEach, describe, expect, it } from "vitest";
import { backfillWorlds } from "./backfill";
import { syncContent } from "./content-sync";
import { loadRootEnv } from "./env";
import { backfillGeneratedEvidenceAndReplay } from "./replay-e2";
import { verifyStudentReplay } from "./replay";
import * as schema from "./schema";

loadRootEnv();

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(__dirname, "../migrations");

function getAdminUrl(): { adminUrl: string; buildDbUrl: (name: string) => string } {
  const base = process.env.DATABASE_URL ?? "postgres://gaps:gaps@localhost:5432/gaps";
  const parsed = new URL(base);
  const buildDbUrl = (name: string) => {
    const u = new URL(parsed.toString());
    u.pathname = `/${name}`;
    return u.toString();
  };
  return { adminUrl: base, buildDbUrl };
}

async function runMigrationSql(client: postgres.Sql, filename: string): Promise<void> {
  const sqlText = readFileSync(resolve(MIGRATIONS_DIR, filename), "utf8");
  const stmts = sqlText
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const stmt of stmts) {
    await client.unsafe(stmt);
  }
}

describe("Phase I4 E2 backfill and E1-only belief replay (§A20.6)", () => {
  const createdDbs: string[] = [];

  afterEach(async () => {
    const { adminUrl } = getAdminUrl();
    const admin = postgres(adminUrl, { max: 1 });
    try {
      for (const dbName of createdDbs) {
        await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      }
      createdDbs.length = 0;
    } finally {
      await admin.end();
    }
  });

  it("reclassifies pre-build generated-content attempts to E2/T3, strips them from concept_beliefs, builds practice_status, and logs counts", async () => {
    const { adminUrl, buildDbUrl } = getAdminUrl();
    const dbName = `gaps_e2_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    createdDbs.push(dbName);

    const admin = postgres(adminUrl, { max: 1 });
    try {
      await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      await admin.unsafe(`CREATE DATABASE "${dbName}"`);
    } finally {
      await admin.end();
    }

    const client = postgres(buildDbUrl(dbName), { max: 1 });
    const db = drizzle(client, { schema });

    try {
      for (const file of [
        "0000_robust_zzzax.sql",
        "0001_learner_signup.sql",
        "0002_young_vulture.sql",
        "0003_wise_mimic.sql",
        "0004_worlds_catalog_model.sql",
      ]) {
        await runMigrationSql(client, file);
      }

      const learnerId = "usr_01I4E2TEST000000000000001";
      const genCourseId = "GEN-VOLCANOES-PREI4";
      const genUnitId = "unit-volcanoes-prei4";
      const genConceptId = `${genCourseId}-C1`;
      const genWorldId = "wld_01I4E2TEST000000000000001";
      const curWorldId = "wld_01I4E2TEST000000000000002";
      const sesGen = "ses_01I4E2TEST000000000000001";
      const sesCur = "ses_01I4E2TEST000000000000002";
      const now = new Date("2026-11-30T05:00:00.000Z");

      await client`
        INSERT INTO categories (id, "group", title, icon, colour, ord)
        VALUES
          ('school-maths', 'school', 'Maths', 'calculator', 'blue', 1),
          ('explore-earth', 'explore', 'Earth', 'flame', 'orange', 2)
      `;
      await client`
        INSERT INTO courses (id, kind, category_id, subject_id, title, student_title, description, icon, status, content_version)
        VALUES
          ('MATH-FRACTIONS', 'curated', 'school-maths', 'MATH', 'Fractions', 'Fractions', 'Parts and wholes', 'pie', 'ready', 1),
          (${genCourseId}, 'generated', 'explore-earth', NULL, 'Volcanoes', 'Volcanoes', 'How volcanoes erupt', 'flame', 'ready', 1)
      `;
      await client`
        INSERT INTO chapters (id, course_id, strand, title, ord)
        VALUES
          ('A', 'MATH-FRACTIONS', 'fractions', 'Meet the fractions', 1),
          (${genUnitId}, ${genCourseId}, 'volcanoes', 'Volcanoes', 1)
      `;
      await client`
        INSERT INTO concepts (id, chapter_id, title, student_title, description, grade_min, grade_max, topo_order)
        VALUES
          ('MATH-FRAC-PART', 'A', 'Parts of a whole', 'Parts of a whole', 'Equal parts of a whole', 6, 6, 1),
          (${genConceptId}, ${genUnitId}, 'Magma vs Lava', 'Magma vs Lava', 'Inside vs surface molten rock', 6, 8, 1)
      `;
      await client`
        INSERT INTO users (id, role, display_name, email, status)
        VALUES (${learnerId}, 'student', 'Pre-I4 Learner', 'pre-i4@test.local', 'active')
      `;
      await client`
        INSERT INTO worlds (id, student_id, course_id, status, origin, focus_concept_id)
        VALUES
          (${genWorldId}, ${learnerId}, ${genCourseId}, 'active', 'user', ${genConceptId}),
          (${curWorldId}, ${learnerId}, 'MATH-FRACTIONS', 'active', 'user', 'MATH-FRAC-PART')
      `;
      await client`
        INSERT INTO item_instances (id, template_id, template_version, seed, concept_id, prompt, answer, hints, worked_example)
        VALUES
          ('itm_e2_1', 'dyn_volc_1', 1, 1, ${genConceptId}, '[]'::jsonb, '{"kind":"choice"}'::jsonb, '[]'::jsonb, '{}'::jsonb),
          ('itm_e2_2', 'dyn_volc_2', 1, 2, ${genConceptId}, '[]'::jsonb, '{"kind":"choice"}'::jsonb, '[]'::jsonb, '{}'::jsonb),
          ('itm_e2_3', 'dyn_volc_3', 1, 3, ${genConceptId}, '[]'::jsonb, '{"kind":"choice"}'::jsonb, '[]'::jsonb, '{}'::jsonb),
          ('itm_e1_1', 'FRAC-PART-01', 1, 101, 'MATH-FRAC-PART', '[]'::jsonb, '{"kind":"fraction"}'::jsonb, '[]'::jsonb, '{}'::jsonb)
      `;
      await client`
        INSERT INTO learning_sessions (id, student_id, world_id, mode, focus_concept_id, status)
        VALUES
          (${sesGen}, ${learnerId}, ${genWorldId}, 'learn', ${genConceptId}, 'completed'),
          (${sesCur}, ${learnerId}, ${curWorldId}, 'learn', 'MATH-FRAC-PART', 'completed')
      `;
      await client`
        INSERT INTO attempts (id, session_id, student_id, world_id, client_attempt_id, step_seq, item_instance_id, concept_id, raw_answer, outcome, assistance_level, try_no, is_review, mode, created_at)
        VALUES
          ('att_gen_1', ${sesGen}, ${learnerId}, ${genWorldId}, 'g1', 1, 'itm_e2_1', ${genConceptId}, 'c1', 'correct', 0, 1, false, 'learn', ${new Date(now.getTime() - 300_000).toISOString()}),
          ('att_gen_2', ${sesGen}, ${learnerId}, ${genWorldId}, 'g2', 2, 'itm_e2_2', ${genConceptId}, 'c1', 'correct', 0, 1, false, 'learn', ${new Date(now.getTime() - 200_000).toISOString()}),
          ('att_gen_3', ${sesGen}, ${learnerId}, ${genWorldId}, 'g3', 3, 'itm_e2_3', ${genConceptId}, 'c1', 'correct', 0, 1, false, 'learn', ${new Date(now.getTime() - 100_000).toISOString()}),
          ('att_cur_1', ${sesCur}, ${learnerId}, ${curWorldId}, 'c1', 1, 'itm_e1_1', 'MATH-FRAC-PART', '1/2', 'correct', 0, 1, false, 'learn', ${now.toISOString()})
      `;
      // Pre-I4 runtime polluted concept_beliefs with demonstrated status for the generated concept
      await client`
        INSERT INTO concept_beliefs (student_id, concept_id, status, estimate, reliability, independent_n, independent_correct_n, policy_version, version)
        VALUES
          (${learnerId}, ${genConceptId}, 'demonstrated', 0.9000, 'supported', 3, 3, 'rules-1.0', 3),
          (${learnerId}, 'MATH-FRAC-PART', 'developing', NULL, 'supported', 1, 1, 'rules-1.0', 1)
      `;

      // Apply 0005 (whose own backfill marks the generated-concept attempts E2), then the later
      // migrations so the D-I1 audit runs on the current schema, sync catalog content, and run
      // backfill + E1 replay.
      await runMigrationSql(client, "0005_intel_runtime.sql");
      await runMigrationSql(client, "0006_author_packs.sql");
      await runMigrationSql(client, "0007_evidence_grade_not_null.sql");
      await runMigrationSql(client, "0008_staff_totp.sql");
      await runMigrationSql(client, "0009_class_memberships.sql");
      await runMigrationSql(client, "0010_needs_teacher_flag_once.sql");
      await runMigrationSql(client, "0011_membership_source_no_staff_added.sql");
      await runMigrationSql(client, "0012_pack_item_trust.sql");
      await runMigrationSql(client, "0013_dispute_status.sql");
      await runMigrationSql(client, "0014_class_item_approvals.sql");
      await runMigrationSql(client, "0015_llm_calls_created_at.sql");
      await runMigrationSql(client, "0016_ai_budget_months.sql");
      await runMigrationSql(client, "0017_llm_calls_finish_reason.sql");
      await runMigrationSql(client, "0018_topic_tiers.sql");
      await runMigrationSql(client, "0019_guardrails.sql");
      await runMigrationSql(client, "0020_cohort_catalog_only.sql");
      await runMigrationSql(client, "0021_self_serve_deletion.sql");
      await runMigrationSql(client, "0022_class_world_assignments.sql");
      await runMigrationSql(client, "0023_solve_chat.sql");
      await syncContent(db);
      await backfillWorlds(db);

      const logs: Array<Record<string, unknown>> = [];
      const summary = await backfillGeneratedEvidenceAndReplay(db, (entry) => logs.push(entry));
      expect(summary.beliefsChanged).toBe(1);
      expect(summary.learnersAffected).toBe(1);
      expect(logs[0]).toMatchObject({
        event: "intel.i4_e2_backfill",
        beliefsChanged: 1,
        learnersAffected: 1,
      });

      const genBeliefRows = await client`
        SELECT status, independent_n FROM concept_beliefs WHERE student_id = ${learnerId} AND concept_id = ${genConceptId}
      `;
      expect(genBeliefRows[0]?.status).toBe("not_assessed");
      expect(genBeliefRows[0]?.independent_n).toBe(0);

      const curBeliefRows = await client`
        SELECT status, independent_n FROM concept_beliefs WHERE student_id = ${learnerId} AND concept_id = 'MATH-FRAC-PART'
      `;
      expect(curBeliefRows[0]?.status).toBe("developing");
      expect(curBeliefRows[0]?.independent_n).toBe(1);

      const pracRows = await client`
        SELECT status, version FROM practice_status WHERE student_id = ${learnerId} AND concept_id = ${genConceptId}
      `;
      expect(pracRows[0]?.status).toBe("confident");
      expect(pracRows[0]?.version).toBe(3);

      const replayRes = await verifyStudentReplay(learnerId, db);
      expect(replayRes.ok).toBe(true);
      expect(replayRes.mismatches).toEqual([]);
    } finally {
      await client.end();
    }
  });
});
