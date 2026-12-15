import { describe, expect, it } from "vitest";
import { replayBeliefs, VERIFIER_VERSION, type CheckedAttempt } from "@gaps/domain";
import {
  gradeMethodV2FixtureItem,
  isMethodV2FixtureWorldEnabled,
  loadMethodV2Fixtures,
  stripMethodV2ItemForClient,
} from "./method-v2/fixture-world";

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
});
