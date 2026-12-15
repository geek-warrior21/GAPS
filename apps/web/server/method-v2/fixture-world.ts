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
