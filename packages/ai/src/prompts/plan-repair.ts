import type { LearnerSnapshot, PlannerMode } from "@gaps/contracts/intel";
import type { ValidationError } from "@gaps/intelligence";
import { buildPlanSystemPrompt } from "./plan";

export const PLAN_REPAIR_PROMPT_VERSION = "plan-repair-1.0";

/**
 * Builds C2 (`plan-repair-1.0`) keeping the C1 SYSTEM message byte-identical so
 * provider prompt caching applies cleanly across plan + repair calls.
 */
export function buildPlanRepairPrompt(
  mode: PlannerMode,
  snapshot: LearnerSnapshot,
  errors: readonly ValidationError[],
  previousPlan: unknown,
): { readonly promptVersion: string; readonly system: string; readonly input: string } {
  const system = buildPlanSystemPrompt(mode);
  const snapshotJson = JSON.stringify(snapshot);
  const errorsJson = JSON.stringify(errors);
  const previousJson =
    typeof previousPlan === "string" ? previousPlan : JSON.stringify(previousPlan);

  const input = `<learner_snapshot>
${snapshotJson}
</learner_snapshot>
Your previous plan failed these checks:
<errors>
${errorsJson}
</errors>
<previous_plan>
${previousJson}
</previous_plan>
Return the full corrected plan as JSON matching SCHEMA. Change only what the errors require. If you
cannot fix a part, remove it; the app fills gaps with its defaults.`;

  return {
    promptVersion: PLAN_REPAIR_PROMPT_VERSION,
    system,
    input,
  };
}
