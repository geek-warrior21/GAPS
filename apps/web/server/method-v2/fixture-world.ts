import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TopicFileV2Schema, type ItemV2, type TopicFileV2 } from "@gaps/contracts";
import type { EvidenceGrade } from "@gaps/contracts/intel";
import {
  verifyAnswerReasonPair,
  verifyKeyed,
  verifyOrderMatch,
  verifyQuantity,
  verifySetMatch,
  verifyUnscoredMethodResponse,
  type MethodV2VerifyResult,
} from "@gaps/domain";
import {
  chooseLeadRouteR4,
  compileMethodV1Arc,
  evaluateR1FastLane,
  evaluateR3FadeSpeed,
  evaluateR5Misconception,
  planR6Review,
  selectTwinItem,
  type MethodDecisionTrace,
  type MethodPhase,
  type MethodRuleId,
  type MethodSettings,
} from "@gaps/intelligence";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");
const FIXTURES_DIR = path.join(REPO_ROOT, "fixtures/content-v2");

/** Keys that must never cross the server→client boundary before an item is resolved (I9). */
const FORBIDDEN_CLIENT_KEYS = new Set([
  "key",
  "answerKey",
  "reasonKey",
  "buggyAnswers",
  "distractorMap",
  "flawTags",
  "modelAnswer",
  "correct",
  "blankAnswer",
]);

export function isMethodV2FixtureWorldEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "production") return false;
  return env.METHOD_V2_FIXTURE_WORLD === "true";
}

export function loadMethodV2Fixtures(env: NodeJS.ProcessEnv = process.env): readonly TopicFileV2[] {
  if (!isMethodV2FixtureWorldEnabled(env)) {
    throw new Error("METHOD_V2_FIXTURE_WORLD_DISABLED");
  }
  const files = readdirSync(FIXTURES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.map((file) => {
    const raw = JSON.parse(readFileSync(path.join(FIXTURES_DIR, file), "utf8")) as unknown;
    return TopicFileV2Schema.parse(raw);
  });
}

function stripForbiddenDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripForbiddenDeep);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_CLIENT_KEYS.has(k)) continue;
      out[k] = stripForbiddenDeep(v);
    }
    return out;
  }
  return value;
}

/**
 * Strips all answer keys, buggy answers, distractor maps, flaw tags, and model answers
 * from a v2 item before sending it to the client (Invariant I9).
 */
export function stripMethodV2ItemForClient(item: ItemV2): Record<string, unknown> {
  return stripForbiddenDeep(item) as Record<string, unknown>;
}

export interface MethodV2FixtureGradeResult {
  readonly outcome: "correct" | "not_yet" | "unscored";
  readonly verifierVersion: string;
  readonly feedbackTarget?: "answer" | "reason" | "both";
  readonly misconceptionId: string | null;
  readonly evidenceGrade: EvidenceGrade;
  readonly role: ItemV2["role"];
  readonly variantGroup: string | null;
  readonly kind: ItemV2["kind"];
  readonly parsedMetadata: Record<string, unknown>;
  /** Revealed only after submit, never before. */
  readonly postSubmitFeedback?: {
    readonly misconceptionId: string;
    readonly refutation?: { expect: string; actually: string; because: string };
    readonly contrast?: { wrong: string; right: string };
  };
}

function mapBuggyToRecord(
  buggyAnswers?: readonly { readonly value: string; readonly misconceptionId: string }[],
): Record<string, string> | undefined {
  if (!buggyAnswers || buggyAnswers.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const b of buggyAnswers) {
    out[b.value] = b.misconceptionId;
  }
  return out;
}

function toStringRaw(rawResponse: unknown): string {
  if (typeof rawResponse === "string") return rawResponse;
  return JSON.stringify(rawResponse ?? "");
}

/**
 * Deterministically grades a v2 fixture item using @gaps/domain verifiers and computes its
 * explicit evidence grade:
 * - unscored kinds (checklist_plan, off_app_task) -> E3 (never changes beliefs)
 * - scored fixture items -> E2 (practice/unreviewed fixture content)
 */
export function gradeMethodV2FixtureItem(
  item: ItemV2,
  rawResponse: unknown,
  conceptMisconceptions: readonly {
    readonly id: string;
    readonly refutation?: { expect: string; actually: string; because: string };
    readonly contrast?: { wrong: string; right: string };
  }[] = [],
): MethodV2FixtureGradeResult {
  const variantGroup = item.variantGroup ?? null;

  if (item.kind === "checklist_plan" || item.kind === "off_app_task") {
    const res = verifyUnscoredMethodResponse(toStringRaw(rawResponse));
    return {
      outcome: res.outcome,
      verifierVersion: res.verifierVersion,
      misconceptionId: null,
      evidenceGrade: "E3",
      role: item.role,
      variantGroup,
      kind: item.kind,
      parsedMetadata: {
        role: item.role,
        variantGroup,
        kind: item.kind,
        response: rawResponse,
      },
    };
  }

  let outcome: "correct" | "not_yet" | "unscored" = "not_yet";
  let verifierVersion = "method-v2-1.0";
  let feedbackTarget: "answer" | "reason" | "both" | undefined;
  let misconceptionId: string | null = null;

  if (item.kind === "answer_reason") {
    const res: MethodV2VerifyResult = verifyAnswerReasonPair(
      toStringRaw(rawResponse),
      item.answerKey,
      item.reasonKey,
      item.distractorMap,
    );
    outcome = res.outcome;
    verifierVersion = res.verifierVersion;
    feedbackTarget = res.feedbackTarget;
    misconceptionId = res.misconceptionId ?? null;
  } else if (item.kind === "text_pick") {
    if (item.mode === "order_events") {
      const expected = Array.isArray(item.key) ? item.key.map(String) : [String(item.key)];
      const res = verifyOrderMatch(toStringRaw(rawResponse), expected);
      outcome = res.outcome;
      verifierVersion = res.verifierVersion;
    } else if (item.mode === "pick_evidence") {
      const expected = Array.isArray(item.key) ? item.key.map(String) : [String(item.key)];
      const res = verifySetMatch(toStringRaw(rawResponse), expected);
      outcome = res.outcome;
      verifierVersion = res.verifierVersion;
    } else {
      const res = verifyKeyed(
        {
          kind: "choice",
          key: String(item.key),
        },
        String(rawResponse ?? ""),
      );
      outcome = res.outcome === "correct" ? "correct" : "not_yet";
      verifierVersion = res.verifierVersion;
      misconceptionId = res.misconceptionId ?? null;
    }
  } else if (item.kind === "worked_step") {
    if (item.mode === "order_steps") {
      const expected = Array.isArray(item.key) ? item.key.map(String) : [String(item.key)];
      const res = verifyOrderMatch(toStringRaw(rawResponse), expected);
      outcome = res.outcome;
      verifierVersion = res.verifierVersion;
    } else {
      const expected = Array.isArray(item.key) ? item.key.join("|") : String(item.key);
      const raw = Array.isArray(rawResponse)
        ? rawResponse.map(String).join("|")
        : String(rawResponse ?? "");
      const res = verifyKeyed(
        {
          kind: "choice",
          key: expected,
          distractorMap: mapBuggyToRecord(item.buggyAnswers),
        },
        raw,
      );
      outcome = res.outcome === "correct" ? "correct" : "not_yet";
      verifierVersion = res.verifierVersion;
      misconceptionId = res.misconceptionId ?? null;
    }
  } else if (item.kind === "exemplar_compare") {
    const res = verifyKeyed(
      {
        kind: "choice",
        key: item.key,
        distractorMap: item.distractorMap,
      },
      String(rawResponse ?? ""),
    );
    outcome = res.outcome === "correct" ? "correct" : "not_yet";
    verifierVersion = res.verifierVersion;
    misconceptionId = res.misconceptionId ?? null;
  } else if (item.kind === "quantity") {
    const res = verifyQuantity(
      {
        kind: "quantity",
        value: item.value,
        acceptedUnits: item.acceptedUnits,
      },
      String(rawResponse ?? ""),
    );
    outcome = res.outcome === "correct" ? "correct" : "not_yet";
    verifierVersion = res.verifierVersion;
    misconceptionId = null;
  } else if (item.kind === "choice") {
    const res = verifyKeyed(
      {
        kind: "choice",
        key: item.key,
        distractorMap: item.distractorMap,
      },
      String(rawResponse ?? ""),
    );
    outcome = res.outcome === "correct" ? "correct" : "not_yet";
    verifierVersion = res.verifierVersion;
    misconceptionId = res.misconceptionId ?? null;
  } else {
    const res = verifyKeyed(
      {
        kind: "choice",
        key: String((item as { key?: unknown }).key ?? ""),
      },
      String(rawResponse ?? ""),
    );
    outcome = res.outcome === "correct" ? "correct" : "not_yet";
    verifierVersion = res.verifierVersion;
    misconceptionId = res.misconceptionId ?? null;
  }

  const matchedMc = misconceptionId
    ? conceptMisconceptions.find((m) => m.id === misconceptionId)
    : undefined;

  return {
    outcome,
    verifierVersion,
    feedbackTarget,
    misconceptionId,
    evidenceGrade: "E2",
    role: item.role,
    variantGroup,
    kind: item.kind,
    parsedMetadata: {
      role: item.role,
      variantGroup,
      kind: item.kind,
    },
    ...(matchedMc
      ? {
          postSubmitFeedback: {
            misconceptionId: matchedMc.id,
            refutation: matchedMc.refutation,
            contrast: matchedMc.contrast,
          },
        }
      : {}),
  };
}

export interface FixtureJourneyOptions {
  /** Simulate answering the PREVIEW probe right unaided (triggers R1 fast lane). */
  readonly probeCorrectUnaided?: boolean;
  /** Simulate triggering a misconception on the first guided/solo item (triggers R5 + twin). */
  readonly triggerMisconceptionOnce?: boolean;
  readonly earlierDueConcepts?: readonly string[];
  readonly settings?: MethodSettings;
}

export interface FixtureJourneyResult {
  readonly slug: string;
  readonly knowledgeType: TopicFileV2["concepts"][number]["knowledgeType"];
  readonly leadRoute: "picture" | "everyday" | "steps";
  readonly phaseSequence: readonly MethodPhase[];
  readonly rulesFired: readonly MethodRuleId[];
  readonly traces: readonly MethodDecisionTrace[];
  readonly servedItemIds: readonly string[];
  readonly clientPayloads: readonly Record<string, unknown>[];
  readonly evidenceGrades: readonly EvidenceGrade[];
}

function correctResponseForItem(item: ItemV2): unknown {
  if (item.kind === "answer_reason") {
    return { answer: item.answerKey, reason: item.reasonKey };
  }
  if (item.kind === "checklist_plan") {
    return { checked: [item.checklist[0] ?? "c1"], planId: "p1" };
  }
  if (item.kind === "off_app_task") {
    return { status: "did_it" };
  }
  if (item.kind === "quantity") {
    const unit = item.acceptedUnits[0] ?? "";
    return unit ? `${item.value} ${unit}` : item.value;
  }
  return (item as { key?: unknown }).key ?? "";
}

function wrongMisconceptionResponseForItem(item: ItemV2): unknown | null {
  if (item.kind === "choice" || item.kind === "exemplar_compare") {
    const entry = Object.entries(item.distractorMap).find(([, mc]) => mc !== "careless");
    return entry ? entry[0] : null;
  }
  if (item.kind === "worked_step" && item.buggyAnswers && item.buggyAnswers.length > 0) {
    return item.buggyAnswers[0]!.value;
  }
  if (item.kind === "answer_reason" && item.distractorMap) {
    const entry = Object.entries(item.distractorMap).find(([, mc]) => mc !== "careless");
    if (entry) return { answer: item.answerKey, reason: entry[0] };
  }
  return null;
}

/**
 * Runs a full Show–Guide–Solo (method-1.0) rules-mode journey over a v2 fixture topic's first
 * concept. Strips every client payload (I9), enforces never-same-item-twice, applies R1–R6,
 * and records phase + ruleFired on every decision trace.
 */
export function runMethodV1FixtureJourney(
  fixture: TopicFileV2,
  options: FixtureJourneyOptions = {},
): FixtureJourneyResult {
  const concept = fixture.concepts[0]!;
  const itemsById = new Map(concept.items.map((it) => [it.id, it]));
  const r4 = chooseLeadRouteR4({
    knowledgeType: concept.knowledgeType,
    learnerHistory: [],
    settings: options.settings,
  });

  const arc = compileMethodV1Arc(concept, {
    leadRoute: r4.route,
    reviewConceptIds: options.earlierDueConcepts ?? [],
    scoredEvidenceGrade: "E2",
    settings: options.settings,
  });

  const traces: MethodDecisionTrace[] = [];
  const rulesFired: MethodRuleId[] = [];
  const seenItemIds = new Set<string>();
  const servedItemIds: string[] = [];
  const clientPayloads: Record<string, unknown>[] = [];
  const evidenceGrades: EvidenceGrade[] = [];
  const sessionMisconceptions: Record<string, number> = {};

  let skipToSolo = false;
  let guideUnassistedStreak = 0;
  let misconceptionTriggered = false;

  for (const step of arc.steps) {
    if (skipToSolo && (step.phase === "SHOW" || step.phase === "GUIDE")) {
      continue;
    }

    let ruleFired: MethodRuleId | null = null;
    let grade: EvidenceGrade = step.evidenceGrade;

    if (step.itemId) {
      const item = itemsById.get(step.itemId);
      if (item && !seenItemIds.has(item.id)) {
        seenItemIds.add(item.id);
        servedItemIds.push(item.id);
        clientPayloads.push(stripMethodV2ItemForClient(item));

        let response: unknown = correctResponseForItem(item);
        let assistance: 0 | 1 | 2 | 3 = 0;

        if (step.kind === "probe" && !options.probeCorrectUnaided) {
          assistance = 1;
        } else if (
          options.triggerMisconceptionOnce &&
          !misconceptionTriggered &&
          (step.kind === "guided_item" || step.kind === "solo_item")
        ) {
          const buggy = wrongMisconceptionResponseForItem(item);
          if (buggy !== null) {
            response = buggy;
            misconceptionTriggered = true;
          }
        }

        const graded = gradeMethodV2FixtureItem(item, response, concept.misconceptions);
        grade = graded.evidenceGrade;

        if (step.kind === "probe") {
          const r1 = evaluateR1FastLane({
            phase: "PREVIEW",
            role: "probe",
            outcome: graded.outcome,
            assistanceLevel: assistance,
            settings: options.settings,
          });
          if (r1.jumpToPhase === "SOLO" && r1.ruleFired) {
            skipToSolo = true;
            ruleFired = r1.ruleFired;
            rulesFired.push(r1.ruleFired);
          }
        }

        if (
          step.phase === "GUIDE" &&
          step.scored &&
          graded.outcome === "correct" &&
          assistance === 0
        ) {
          guideUnassistedStreak += 1;
          const r3 = evaluateR3FadeSpeed({
            phase: "GUIDE",
            guideUnassistedStreak,
            guideRung2PlusCount: 0,
            extraModelsUsed: 0,
            settings: options.settings,
          });
          if (r3.action === "early_exit_to_solo" && r3.ruleFired) {
            skipToSolo = true;
            ruleFired = r3.ruleFired;
            rulesFired.push(r3.ruleFired);
          }
        }

        if (graded.outcome === "not_yet" && graded.misconceptionId) {
          const r5 = evaluateR5Misconception(graded.misconceptionId, sessionMisconceptions);
          sessionMisconceptions[graded.misconceptionId] =
            (sessionMisconceptions[graded.misconceptionId] ?? 0) + 1;
          if (r5.ruleFired) {
            ruleFired = r5.ruleFired;
            rulesFired.push(r5.ruleFired);
            const twin = selectTwinItem(concept.items, item, seenItemIds);
            if (twin) {
              seenItemIds.add(twin.id);
              servedItemIds.push(twin.id);
              clientPayloads.push(stripMethodV2ItemForClient(twin));
              const twinGrade = gradeMethodV2FixtureItem(
                twin,
                correctResponseForItem(twin),
                concept.misconceptions,
              );
              evidenceGrades.push(twinGrade.evidenceGrade);
              traces.push({
                stepId: `${step.id}_twin`,
                phase: step.phase,
                kind: step.kind,
                ruleFired: r5.ruleFired,
                itemId: twin.id,
                evidenceGrade: twinGrade.evidenceGrade,
              });
            }
          }
        }
      }
    }

    if (step.phase === "ADVANCE") {
      const r6 = planR6Review(concept.key, options.earlierDueConcepts ?? []);
      ruleFired = r6.ruleFired;
      rulesFired.push(r6.ruleFired);
    }

    evidenceGrades.push(grade);
    traces.push({
      stepId: step.id,
      phase: step.phase,
      kind: step.kind,
      ruleFired,
      route: step.route,
      itemId: step.itemId,
      evidenceGrade: grade,
    });
  }

  const phaseSequence: MethodPhase[] = [];
  for (const t of traces) {
    if (phaseSequence[phaseSequence.length - 1] !== t.phase) {
      phaseSequence.push(t.phase);
    }
  }

  return {
    slug: fixture.slug,
    knowledgeType: concept.knowledgeType,
    leadRoute: arc.leadRoute,
    phaseSequence,
    rulesFired,
    traces,
    servedItemIds,
    clientPayloads,
    evidenceGrades,
  };
}
