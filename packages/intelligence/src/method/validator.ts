import type { Beat, LessonPlan } from "@gaps/contracts/intel";
import {
  DEFAULT_METHOD_SETTINGS,
  METHOD_PHASES,
  selectConceptMethod,
  type MethodPhase,
  type MethodSettings,
} from "./record";

/**
 * Ensures any AI-generated LessonPlan (in shadow or on mode) for a Content Standard v2 concept
 * stays strictly inside Show–Guide–Solo (method-1.0):
 * - Planner may choose lead route (picture | everyday | steps), hook theme, and pacing within R1–R6.
 * - Rejects any plan that skips, reorders, or adds phases outside PREVIEW -> SHOW -> GUIDE -> SOLO -> REFLECT -> ADVANCE.
 */

export interface MethodPlanViolation {
  readonly code:
    | "V_METHOD_UNKNOWN_PHASE"
    | "V_METHOD_REORDERED_PHASE"
    | "V_METHOD_SKIPPED_PHASE"
    | "V_METHOD_INVALID_ROUTE";
  readonly path: string;
  readonly message: string;
}

export interface MethodPlanValidationResult {
  readonly ok: boolean;
  readonly violations: readonly MethodPlanViolation[];
}

const VALID_ROUTES = new Set(["picture", "everyday", "steps"]);

export function mapBeatToMethodPhase(beat: Beat): MethodPhase | null {
  switch (beat.action) {
    case "PREVIEW":
    case "DIAGNOSE":
    case "REVIEW_PREREQUISITE":
      return "PREVIEW";
    case "EXPLAIN":
    case "VISUALIZE":
    case "WORKED_EXAMPLE":
      return "SHOW";
    case "GUIDED_PRACTICE":
      return "GUIDE";
    case "INDEPENDENT_PRACTICE":
    case "RETRIEVAL_REVIEW":
      return "SOLO";
    case "REFLECT":
      return "REFLECT";
    case "ADVANCE":
      return "ADVANCE";
    default:
      return null;
  }
}

export function validatePlanInsideMethodV1(
  plan: LessonPlan,
  hasV2Content: boolean,
  settings: MethodSettings = DEFAULT_METHOD_SETTINGS,
): MethodPlanValidationResult {
  if (selectConceptMethod(hasV2Content, settings) !== "method-1.0") {
    return { ok: true, violations: [] };
  }

  const violations: MethodPlanViolation[] = [];
  const seenPhases = new Set<MethodPhase>();
  let maxPhaseIdx = -1;

  for (let i = 0; i < plan.arc.length; i += 1) {
    const beat = plan.arc[i]!;
    const phase = mapBeatToMethodPhase(beat);
    if (!phase) {
      violations.push({
        code: "V_METHOD_UNKNOWN_PHASE",
        path: `arc[${i}].action`,
        message: `Action ${beat.action} is outside method-1.0 phases.`,
      });
      continue;
    }

    const idx = METHOD_PHASES.indexOf(phase);
    if (idx < maxPhaseIdx) {
      violations.push({
        code: "V_METHOD_REORDERED_PHASE",
        path: `arc[${i}]`,
        message: `Phase ${phase} cannot appear after ${METHOD_PHASES[maxPhaseIdx]}.`,
      });
    } else {
      maxPhaseIdx = idx;
    }
    seenPhases.add(phase);

    if (beat.action === "EXPLAIN" && beat.params && "route" in beat.params) {
      const route = String(beat.params.route ?? "");
      if (route && !VALID_ROUTES.has(route)) {
        violations.push({
          code: "V_METHOD_INVALID_ROUTE",
          path: `arc[${i}].params.route`,
          message: `Invalid lead route "${route}" for method-1.0.`,
        });
      }
    }
  }

  for (const requiredPhase of METHOD_PHASES) {
    if (!seenPhases.has(requiredPhase)) {
      violations.push({
        code: "V_METHOD_SKIPPED_PHASE",
        path: "arc",
        message: `Plan skipped required method-1.0 phase ${requiredPhase}.`,
      });
    }
  }

  return { ok: violations.length === 0, violations };
}
