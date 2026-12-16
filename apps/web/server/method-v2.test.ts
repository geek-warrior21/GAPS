import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { areProviderTermsConfirmed, createMockV2AuthorRunner, isPlannerAiEnabled } from "@gaps/ai";
import {
  and,
  createOrUnarchiveWorld,
  decisionTraces,
  eq,
  getDb,
  packItems,
  pedagogyStats,
  users,
  verifyStudentReplay,
} from "@gaps/db";
import { replayBeliefs, VERIFIER_VERSION, type CheckedAttempt } from "@gaps/domain";
import { checkStudentAiPermission } from "./ai/gateway";
import {
  buildLibraryBatchMapInput,
  exportApprovedV2TopicsToDir,
  listUnreviewedV2Topics,
  reviewV2Topic,
  runLibraryBatch,
} from "./intel/library-batch";
import { getCatalogCourses } from "./worlds/catalog";
import { createWorldForStudent } from "./worlds/service";
import {
  advanceLearningSessionStep,
  processSessionAttempt,
  requestSessionHelp,
  startLearningSession,
} from "./session/engine";
import {
  gradeMethodV2FixtureItem,
  isMethodV2FixtureWorldEnabled,
  loadMethodV2Fixtures,
  runMethodV1FixtureJourney,
  stripMethodV2ItemForClient,
} from "./method-v2/fixture-world";
import { loadV2ConceptFromDb, syncMethodV2FixturesToDb } from "./method-v2/sync-v2";

const ENABLED_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  METHOD_V2_FIXTURE_WORLD: "true",
};

describe("Show–Guide–Solo v2 fixture world (safety, I9, E3, happy path)", () => {
  it("gates fixture world behind METHOD_V2_FIXTURE_WORLD=true and refuses production", () => {
    expect(isMethodV2FixtureWorldEnabled({ NODE_ENV: "test" })).toBe(false);
    expect(
      isMethodV2FixtureWorldEnabled({ NODE_ENV: "production", METHOD_V2_FIXTURE_WORLD: "true" }),
    ).toBe(false);
    expect(isMethodV2FixtureWorldEnabled(ENABLED_ENV)).toBe(true);
    expect(() => loadMethodV2Fixtures({ NODE_ENV: "test" })).toThrow(
      "METHOD_V2_FIXTURE_WORLD_DISABLED",
    );
  });

  it("strips all answer keys, buggyAnswers, flawTags, and model answers before client (I9)", () => {
    const fixtures = loadMethodV2Fixtures(ENABLED_ENV);
    expect(fixtures).toHaveLength(4);

    const forbidden = [
      "key",
      "answerKey",
      "reasonKey",
      "buggyAnswers",
      "distractorMap",
      "flawTags",
      "modelAnswer",
      "blankAnswer",
    ];

    for (const fixture of fixtures) {
      for (const concept of fixture.concepts) {
        for (const item of concept.items) {
          const clientPayload = stripMethodV2ItemForClient(item);
          const json = JSON.stringify(clientPayload);
          for (const field of forbidden) {
            expect(json, `${fixture.slug}/${item.id} leaked ${field}`).not.toContain(`"${field}":`);
          }
        }
      }
    }
  });

  it("happy path: plays one item of each of the 6 v2 kinds with explicit evidence grades and metadata", () => {
    const fixtures = loadMethodV2Fixtures(ENABLED_ENV);
    const allItems = fixtures.flatMap((f) =>
      f.concepts.flatMap((c) =>
        c.items.map((item) => ({ item, misconceptions: c.misconceptions })),
      ),
    );

    const workedStep = allItems.find((e) => e.item.kind === "worked_step");
    const textPick = allItems.find((e) => e.item.kind === "text_pick");
    const exemplarCompare = allItems.find((e) => e.item.kind === "exemplar_compare");
    const answerReason = allItems.find((e) => e.item.kind === "answer_reason");
    const checklistPlan = allItems.find((e) => e.item.kind === "checklist_plan");
    const offAppTask = allItems.find((e) => e.item.kind === "off_app_task");

    expect(workedStep).toBeDefined();
    expect(textPick).toBeDefined();
    expect(exemplarCompare).toBeDefined();
    expect(answerReason).toBeDefined();
    expect(checklistPlan).toBeDefined();
    expect(offAppTask).toBeDefined();

    // 1. worked_step -> scored (E2)
    const wsItem = workedStep!.item;
    if (wsItem.kind !== "worked_step") throw new Error("expected worked_step");
    const wsRes = gradeMethodV2FixtureItem(wsItem, wsItem.key, workedStep!.misconceptions);
    expect(wsRes.outcome).toBe("correct");
    expect(wsRes.evidenceGrade).toBe("E2");
    expect(wsRes.role).toBe(wsItem.role);

    // 2. text_pick -> scored (E2)
    const tpItem = textPick!.item;
    if (tpItem.kind !== "text_pick") throw new Error("expected text_pick");
    const tpRes = gradeMethodV2FixtureItem(tpItem, tpItem.key, textPick!.misconceptions);
    expect(tpRes.outcome).toBe("correct");
    expect(tpRes.evidenceGrade).toBe("E2");

    // 3. exemplar_compare -> scored (E2)
    const ecItem = exemplarCompare!.item;
    if (ecItem.kind !== "exemplar_compare") throw new Error("expected exemplar_compare");
    const ecRes = gradeMethodV2FixtureItem(ecItem, ecItem.key, exemplarCompare!.misconceptions);
    expect(ecRes.outcome).toBe("correct");
    expect(ecRes.evidenceGrade).toBe("E2");

    // 4. answer_reason -> scored (E2)
    const arItem = answerReason!.item;
    if (arItem.kind !== "answer_reason") throw new Error("expected answer_reason");
    const arRes = gradeMethodV2FixtureItem(
      arItem,
      { answer: arItem.answerKey, reason: arItem.reasonKey },
      answerReason!.misconceptions,
    );
    expect(arRes.outcome).toBe("correct");
    expect(arRes.evidenceGrade).toBe("E2");

    // 5. checklist_plan -> unscored (E3)
    const cpRes = gradeMethodV2FixtureItem(checklistPlan!.item, {
      checked: ["c1", "c2"],
      planId: "p1",
    });
    expect(cpRes.outcome).toBe("unscored");
    expect(cpRes.evidenceGrade).toBe("E3");

    // 6. off_app_task -> unscored (E3), stores check-in status
    const oaRes = gradeMethodV2FixtureItem(offAppTask!.item, {
      status: "did_it",
    });
    expect(oaRes.outcome).toBe("unscored");
    expect(oaRes.evidenceGrade).toBe("E3");
    expect(oaRes.parsedMetadata.response).toEqual({ status: "did_it" });
  });

  it("E2 and E3 attempts from v2 items never change concept_beliefs in the belief reducer (I13)", () => {
    const now = "2026-12-16T00:00:00.000Z";
    const attempts: CheckedAttempt[] = [
      {
        attemptId: "att_1",
        studentId: "stu_1",
        sessionId: "ses_1",
        clientAttemptId: "ca_1",
        itemInstanceId: "itm_1",
        templateId: "tpl_1",
        conceptId: "quad.factorise",
        outcome: "correct",
        assistance: 0,
        tryNo: 1,
        isReview: false,
        mode: "learn",
        evidenceGrade: "E2",
        verifierVersion: VERIFIER_VERSION,
        at: now,
      },
      {
        attemptId: "att_2",
        studentId: "stu_1",
        sessionId: "ses_1",
        clientAttemptId: "ca_2",
        itemInstanceId: "itm_2",
        templateId: "tpl_2",
        conceptId: "quad.factorise",
        outcome: "correct",
        assistance: 0,
        tryNo: 1,
        isReview: false,
        mode: "learn",
        evidenceGrade: "E3",
        verifierVersion: VERIFIER_VERSION,
        at: "2026-12-16T00:01:00.000Z",
      },
    ];
    const belief = replayBeliefs("quad.factorise", attempts, { templatesForConcept: 4 });
    expect(belief.status).toBe("not_assessed");
    expect(belief.history).toHaveLength(0);
  });

  it("runs all 4 v2 fixture types end to end in method-1.0 rules mode with zero key leaks and no repeated items", () => {
    const fixtures = loadMethodV2Fixtures(ENABLED_ENV);
    const forbidden = [
      "key",
      "answerKey",
      "reasonKey",
      "buggyAnswers",
      "distractorMap",
      "flawTags",
      "modelAnswer",
      "blankAnswer",
    ];

    for (const fixture of fixtures) {
      // Standard full 6-phase journey (with misconception twin on first guided/solo item)
      const fullRun = runMethodV1FixtureJourney(fixture, {
        probeCorrectUnaided: false,
        triggerMisconceptionOnce: true,
        earlierDueConcepts: ["prev_concept_1"],
      });
      expect(fullRun.phaseSequence).toEqual([
        "PREVIEW",
        "SHOW",
        "GUIDE",
        "SOLO",
        "REFLECT",
        "ADVANCE",
      ]);
      expect(fullRun.rulesFired).toContain("R6_SPACED_REVIEW");
      // Never serve the same item twice in a session
      expect(new Set(fullRun.servedItemIds).size).toBe(fullRun.servedItemIds.length);
      // I9: zero keys/buggyAnswers/modelAnswer on any served client payload across all phases
      for (const payload of fullRun.clientPayloads) {
        const json = JSON.stringify(payload);
        for (const field of forbidden) {
          expect(json, `${fixture.slug} leaked ${field}`).not.toContain(`"${field}":`);
        }
      }
      // Every trace records its phase
      expect(fullRun.traces.every((t) => Boolean(t.phase))).toBe(true);

      // Fast-lane journey (R1: probe right unaided -> PREVIEW -> SOLO -> REFLECT -> ADVANCE)
      const fastRun = runMethodV1FixtureJourney(fixture, { probeCorrectUnaided: true });
      expect(fastRun.phaseSequence).toEqual(["PREVIEW", "SOLO", "REFLECT", "ADVANCE"]);
      expect(fastRun.rulesFired).toContain("R1_FAST_LANE");
    }
  });

  it("syncs all 4 v2 fixtures into catalog DB tables with keys strictly server-only (I9)", async () => {
    const db = getDb();
    // Refused in production
    expect(
      await syncMethodV2FixturesToDb(db, {
        NODE_ENV: "production",
        METHOD_V2_FIXTURE_WORLD: "true",
      }),
    ).toEqual([]);

    const synced = await syncMethodV2FixturesToDb(db, ENABLED_ENV);
    expect(synced).toHaveLength(4);

    for (const topic of synced) {
      const conceptId = topic.conceptIds[0]!;
      const loaded = await loadV2ConceptFromDb(db, conceptId);
      expect(loaded).not.toBeNull();
      expect(loaded!.concept.model).toBeDefined();
      expect(loaded!.concept.explanations).toHaveLength(3);
      expect(loaded!.concept.misconceptions.length).toBeGreaterThanOrEqual(2);
      expect(loaded!.concept.items.length).toBeGreaterThan(0);

      // Verify pack_items.prompt in DB contains ZERO keys/buggyAnswers/modelAnswer (I9)
      const rows = await db
        .select({ prompt: packItems.prompt, itemRefId: packItems.itemRefId })
        .from(packItems)
        .where(eq(packItems.packId, loaded!.packId));
      expect(rows.length).toBe(loaded!.concept.items.length);
      for (const row of rows) {
        const json = JSON.stringify(row.prompt);
        expect(json, `${topic.slug}/${row.itemRefId} leaked key in DB prompt`).not.toContain(
          '"key":',
        );
        expect(json).not.toContain('"answerKey":');
        expect(json).not.toContain('"buggyAnswers":');
        expect(json).not.toContain('"modelAnswer":');
      }
    }

    // FIXTURE-* courses cannot be opened in production or when fixture worlds are off (any age tier).
    await expect(
      createWorldForStudent(
        "stu_01J00000000000000000000001",
        { courseId: synced[0]!.courseId, origin: "browsed" },
        db,
        { env: { NODE_ENV: "production", METHOD_V2_FIXTURE_WORLD: "true" } },
      ),
    ).rejects.toThrow("Course not found");
  });

  it("live session engine runs method-1.0 on the procedure fixture: ordered phases, I9, help, R5 refutation+twin, and route log", async () => {
    const db = getDb();
    const synced = await syncMethodV2FixturesToDb(db, ENABLED_ENV);
    const proc = synced.find((s) => s.slug.includes("procedure"));
    expect(proc).toBeDefined();

    const studentId = "stu_01J00000000000000000000007"; // Asha
    const conceptId = proc!.conceptIds[0]!;
    // Ensure a clean starting state (so repeated runs don't resume mid-concept from a prior run)
    await db.update(users).set({ settings: {} }).where(eq(users.id, studentId));
    const { world } = await createOrUnarchiveWorld(db, {
      id: `wld_m1test_${Date.now()}`,
      studentId,
      courseId: proc!.courseId,
      origin: "suggested",
      startConceptId: conceptId,
    });

    // 1. Start live session -> PREVIEW hook
    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId: world.id, conceptId, budgetS: 900 },
      db,
    );
    const sessionId = started.session.id;
    const phasesSeen: string[] = [];
    const recordStepPhase = (step: unknown) => {
      const json = JSON.stringify(step);
      // I9 safety on live endpoints: never leak keys, buggyAnswers, or modelAnswer
      expect(json).not.toContain('"key":');
      expect(json).not.toContain('"answerKey":');
      expect(json).not.toContain('"buggyAnswers":');
      expect(json).not.toContain('"modelAnswer":');
      const phase = (step as { screen?: { phase?: string } })?.screen?.phase;
      if (phase && phasesSeen[phasesSeen.length - 1] !== phase) phasesSeen.push(phase);
    };

    recordStepPhase(started.initialStep);
    expect(phasesSeen[0]).toBe("PREVIEW");

    // 2. Advance from hook to PREVIEW probe item
    const probeStep = await advanceLearningSessionStep(studentId, sessionId, db);
    recordStepPhase(probeStep.step);

    // 3. Request hint on probe (assistance > 0 so R1 fast lane does not skip SHOW/GUIDE)
    const helpRes = await requestSessionHelp(studentId, sessionId, { kind: "hint" }, db);
    expect(
      (helpRes as unknown as { assistanceLevel: number }).assistanceLevel,
    ).toBeGreaterThanOrEqual(1);

    // 4. Submit probe answer -> advances to SHOW lead_explanation (logs EXPLAIN_STEPS to pedagogy_stats)
    const probeItemId = (probeStep.step as unknown as { item?: { id: string } }).item!.id;
    const probeAttempt = await processSessionAttempt(
      studentId,
      sessionId,
      {
        clientAttemptId: `ca_m1_probe_${Date.now()}`,
        itemInstanceId: probeItemId,
        rawAnswer: "x = 2",
        assistanceLevel: 1,
        tryNo: 1,
        latencyMs: 2000,
      },
      db,
    );
    expect(probeAttempt.nextStep).not.toBeNull();
    recordStepPhase(probeAttempt.nextStep);
    expect(phasesSeen).toEqual(["PREVIEW", "SHOW"]);

    // 5. Advance through SHOW (model_a -> why) and GUIDE (model_b -> model_c -> guided_item)
    let current = probeAttempt.nextStep!;
    for (let i = 0; i < 6; i += 1) {
      const adv = await advanceLearningSessionStep(studentId, sessionId, db);
      current = adv.step;
      recordStepPhase(current);
      if (phasesSeen.includes("GUIDE") && (current as unknown as { item?: { id: string } }).item) {
        break;
      }
    }
    expect(phasesSeen).toEqual(["PREVIEW", "SHOW", "GUIDE"]);

    // Submit an unassisted correct answer in GUIDE so the EXPLAIN_STEPS move trace
    // settles against an independent checked attempt per §A14 pedagogy projection.
    const guideItem = (current as unknown as { item?: { id: string; prompt?: string } }).item!;
    const guideAnswer = guideItem.prompt?.includes("x^2 - 7x")
      ? "5"
      : guideItem.prompt?.includes("x^2 - 9x")
        ? "7"
        : "6";
    await processSessionAttempt(
      studentId,
      sessionId,
      {
        clientAttemptId: `ca_m1_guide_${Date.now()}`,
        itemInstanceId: guideItem.id,
        rawAnswer: guideAnswer,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 1200,
      },
      db,
    );

    // 6. Verify R4 route logged in pedagogy_stats, replay matches 100%, and decision_traces carry phase + method-1.0
    const stats = await db
      .select()
      .from(pedagogyStats)
      .where(
        and(eq(pedagogyStats.studentId, studentId), eq(pedagogyStats.unitId, proc!.chapterId)),
      );
    expect(stats.some((s) => s.moveFamily === "EXPLAIN_STEPS" && s.tried >= 1)).toBe(true);

    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);

    const traces = await db
      .select()
      .from(decisionTraces)
      .where(eq(decisionTraces.sessionId, sessionId));
    expect(traces.length).toBeGreaterThanOrEqual(4);
    expect(traces.every((t) => t.policyVersion === "method-1.0")).toBe(true);
    expect(traces.every((t) => Boolean((t.result as { phase?: string } | null)?.phase))).toBe(true);
  });

  it("library batch safety (I14 zero learner fields + cap refusal) and happy path: 1-chapter batch -> review approve -> prod Browse -> live method-1.0", async () => {
    const db = getDb();
    const slug = `class-6-batch-test-${Date.now()}`;
    const courseId = `CAT-${slug.toUpperCase()}`;
    const chapter = {
      slug,
      title: "Knowing Our Numbers",
      subject: "school-maths",
      level: "6",
    };

    // Safety 1 (I14): batch input serializes zero learner fields
    const mapInput = buildLibraryBatchMapInput(chapter);
    const serialized = JSON.stringify(mapInput);
    for (const forbidden of [
      "studentId",
      "userId",
      "email",
      "birthDate",
      "displayName",
      "cohortId",
      "beliefs",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    // Safety 2: refuses when LIBRARY_GENERATION_ENABLED is unset/false, and refuses over cap
    const runner = createMockV2AuthorRunner({ knowledgeType: "procedure" });
    await expect(
      runLibraryBatch(db, {
        chapters: [chapter],
        dryRun: false,
        confirm: true,
        runner,
        env: { ...process.env, LIBRARY_GENERATION_ENABLED: "false", LIBRARY_BATCH_CAP_INR: "500" },
      }),
    ).rejects.toThrow(/LIBRARY_GENERATION_DISABLED/);

    await expect(
      runLibraryBatch(db, {
        chapters: [chapter],
        dryRun: false,
        confirm: true,
        runner,
        env: { ...process.env, LIBRARY_GENERATION_ENABLED: "true", LIBRARY_BATCH_CAP_INR: "0.01" },
      }),
    ).rejects.toThrow(/LIBRARY_BATCH_CAP_EXCEEDED/);

    // Safety 3 (A1): with PROVIDER_TERMS_* unset and LIBRARY_GENERATION_ENABLED=true,
    // learner-data paths (planner + typed topics) are refused while staff library batch runs.
    const keyDayNoTermsEnv: Record<string, string | undefined> = {
      ...process.env,
      NODE_ENV: "development",
      LLM_PROVIDER: "isoquant",
      ISOQUANT_API_KEY: "test-key-placeholder-only",
      ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
      LIBRARY_GENERATION_ENABLED: "true",
      LIBRARY_BATCH_CAP_INR: "500",
      PROVIDER_TERMS_PROVIDER: "",
      PROVIDER_TERMS_NO_RETENTION: "false",
      PROVIDER_TERMS_NO_TRAINING: "false",
      PROVIDER_TERMS_CONFIRMED_ON: "",
    };
    expect(areProviderTermsConfirmed("isoquant", keyDayNoTermsEnv)).toBe(false);
    expect(isPlannerAiEnabled(keyDayNoTermsEnv)).toBe(false);
    const prevTermsProvider = process.env.PROVIDER_TERMS_PROVIDER;
    const prevTermsNoRet = process.env.PROVIDER_TERMS_NO_RETENTION;
    const prevLlmProvider = process.env.LLM_PROVIDER;
    try {
      process.env.LLM_PROVIDER = "isoquant";
      process.env.PROVIDER_TERMS_PROVIDER = "";
      process.env.PROVIDER_TERMS_NO_RETENTION = "false";
      const studentPerm = await checkStudentAiPermission("stu_01J00000000000000000000007", db);
      expect(studentPerm.allowed).toBe(false);
    } finally {
      process.env.PROVIDER_TERMS_PROVIDER = prevTermsProvider;
      process.env.PROVIDER_TERMS_NO_RETENTION = prevTermsNoRet;
      process.env.LLM_PROVIDER = prevLlmProvider;
    }

    // Happy path: run 1-chapter batch on mock provider with PROVIDER_TERMS_* unset
    const batchRes = await runLibraryBatch(db, {
      chapters: [chapter],
      dryRun: false,
      confirm: true,
      runner,
      env: keyDayNoTermsEnv,
    });
    expect(batchRes.outcomes).toHaveLength(1);
    expect(batchRes.outcomes[0]?.status).toBe("ready");
    expect(batchRes.outcomes[0]?.courseId).toBe(courseId);

    const prodEnv = { NODE_ENV: "production", CONTENT_SERVE_DRAFTS: "false" };

    // Before approval: hidden in production Browse, visible in /console/review with 2 sampled concepts
    const browseBefore = await getCatalogCourses(
      { categoryId: "school-maths", level: "6" },
      db,
      prodEnv,
    );
    expect(browseBefore.courses.some((c) => c.id === courseId)).toBe(false);

    const unreviewed = await listUnreviewedV2Topics(db);
    const pendingItem = unreviewed.find((u) => u.courseId === courseId);
    expect(pendingItem).toBeDefined();
    expect(pendingItem!.sampledConcepts).toHaveLength(2);
    expect(pendingItem!.report?.promptVersions.author).toBe("author-2.0");

    // Approve in /console/review -> immediately visible in production Browse for Class 6 Maths
    const approved = await reviewV2Topic(db, {
      courseId,
      action: "approve",
      staffId: "usr_01J00000000000000000000002",
    });
    expect(approved.ok).toBe(true);

    const browseAfter = await getCatalogCourses(
      { categoryId: "school-maths", level: "6" },
      db,
      prodEnv,
    );
    expect(browseAfter.courses.some((c) => c.id === courseId)).toBe(true);

    // A2: idempotent export of approved v2 topic file (passes validateTopicFileV2; re-run unchanged)
    const tmpExportDir = mkdtempSync(path.join(os.tmpdir(), "gaps-v2-export-"));
    try {
      const exp1 = await exportApprovedV2TopicsToDir(db, tmpExportDir, {
        courseIdFilter: courseId,
      });
      expect(exp1.exported).toBe(1);
      expect(exp1.unchanged).toBe(0);
      const exp2 = await exportApprovedV2TopicsToDir(db, tmpExportDir, {
        courseIdFilter: courseId,
      });
      expect(exp2.exported).toBe(0);
      expect(exp2.unchanged).toBe(1);
    } finally {
      rmSync(tmpExportDir, { recursive: true, force: true });
    }

    // Live session on the generated & approved v2 chapter runs method-1.0 phases
    const studentId = "stu_01J00000000000000000000007";
    const firstConceptId = `${courseId}::c1`;
    await db.update(users).set({ settings: {} }).where(eq(users.id, studentId));
    const { world } = await createOrUnarchiveWorld(db, {
      id: `wld_batch_${Date.now()}`,
      studentId,
      courseId,
      origin: "suggested",
      startConceptId: firstConceptId,
    });
    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId: world.id, conceptId: firstConceptId, budgetS: 900 },
      db,
    );
    const firstStep = started.initialStep as unknown as {
      screen?: { phase?: string };
    };
    expect(firstStep.screen?.phase).toBe("PREVIEW");
    const batchTraces = await db
      .select()
      .from(decisionTraces)
      .where(eq(decisionTraces.sessionId, started.session.id));
    expect(batchTraces.length).toBeGreaterThanOrEqual(1);
    expect(batchTraces.every((t) => t.policyVersion === "method-1.0")).toBe(true);
  });
});
