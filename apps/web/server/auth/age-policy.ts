import { SignupAgePolicySchema, type SignupAgePolicy } from "@gaps/contracts";
import { log } from "../log";

const warnedInvalidPolicies = new Set<string>();

/** Resets deduplicated warning state between tests. */
export function resetLearnerAgePolicyWarnings(): void {
  warnedInvalidPolicies.clear();
}

/**
 * Resolves `LEARNER_AGE_POLICY` ("open" when unset).
 * Unknown non-empty values fail closed to "adult_only" and log one warning per distinct value.
 */
export function getLearnerAgePolicy(
  raw: string | undefined = process.env.LEARNER_AGE_POLICY,
): SignupAgePolicy {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return "open";
  }
  const parsed = SignupAgePolicySchema.safeParse(trimmed);
  if (parsed.success) {
    return parsed.data;
  }
  if (!warnedInvalidPolicies.has(trimmed)) {
    warnedInvalidPolicies.add(trimmed);
    log.warn("auth.learner_age_policy.invalid", {
      value: trimmed.slice(0, 64),
      fallback: "adult_only",
    });
  }
  return "adult_only";
}
