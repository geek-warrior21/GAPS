import { resolveTotpKey, type TotpKeyResolution } from "@gaps/db";
import { log } from "../log";
import {
  isLocalBrowserTestHarness,
  isProductionRuntime,
  runtimeEnv,
  type RuntimeEnv,
} from "../runtime-policy";

/**
 * The key that encrypts staff TOTP secrets. Production needs TOTP_SECRET_KEY (32 bytes, base64);
 * without it staff_admin sign-in fails closed and /api/v1/health reports it. Development and the
 * local browser-test harness fall back to the fixed development key.
 */
export function staffTotpKey(env: RuntimeEnv = runtimeEnv()): TotpKeyResolution {
  const allowDevKey = !isProductionRuntime(env) || isLocalBrowserTestHarness(env);
  const resolved = resolveTotpKey(env, allowDevKey);
  if (!resolved.ok) logMissingKeyOnce(resolved.reason);
  return resolved;
}

export type StaffTotpHealth = "ok" | "dev_key" | "unavailable";

/** For /api/v1/health: whether staff_admin sign-in can work at all. */
export function staffTotpHealth(env: RuntimeEnv = runtimeEnv()): StaffTotpHealth {
  const resolved = staffTotpKey(env);
  if (!resolved.ok) return "unavailable";
  return resolved.isDevKey ? "dev_key" : "ok";
}

let loggedMissingKey = false;
function logMissingKeyOnce(reason: "missing" | "invalid"): void {
  if (loggedMissingKey) return;
  loggedMissingKey = true;
  log.error("auth.staff_totp_key_unavailable", { reason });
}

/** Test hook: lets a test observe the single error log again. */
export function resetStaffTotpKeyLogForTests(): void {
  loggedMissingKey = false;
}
