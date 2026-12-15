import { describe, expect, it } from "vitest";
import { eq, getDb, packItems } from "@gaps/db";
import { replayBeliefs, VERIFIER_VERSION, type CheckedAttempt } from "@gaps/domain";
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
  });
});
