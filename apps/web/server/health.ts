import { getLlmHealthStatus, isRealProvider, readAiEnv, type LlmHealthStatus } from "@gaps/ai";
import { HealthResponseSchema, type HealthResponse } from "@gaps/contracts";
import { checkDatabaseHealth, loadRootEnv, type DatabaseHealthResult } from "@gaps/db";
import { APP_VERSION } from "./env";
import { staffTotpHealth } from "./auth/totp-key";
import { log } from "./log";

export interface HealthDependencies {
  readonly checkDb?: () => Promise<DatabaseHealthResult>;
  readonly checkLlm?: () => LlmHealthStatus;
  readonly env?: Record<string, string | undefined>;
  readonly version?: string;
}

/**
 * E2.3: whether learner data may reach the configured provider (written terms confirmed). Shown
 * only when a real provider is configured; mock and disabled send nothing anywhere.
 */
function providerTermsField(env: Record<string, string | undefined>): {
  aiProviderTerms?: "confirmed" | "pending";
} {
  const cfg = readAiEnv(env);
  if (!isRealProvider(cfg.provider)) return {};
  return { aiProviderTerms: cfg.zdrConfirmed ? "confirmed" : "pending" };
}

export async function getHealthSnapshot(
  deps: HealthDependencies = {},
): Promise<{ httpStatus: 200 | 503; body: HealthResponse }> {
  loadRootEnv();
  const checkDb = deps.checkDb ?? (() => checkDatabaseHealth());
  const checkLlm = deps.checkLlm ?? (() => getLlmHealthStatus());
  const version = deps.version ?? APP_VERSION;

  const dbResult = await checkDb();
  const llm = checkLlm();

  const body = HealthResponseSchema.parse({
    status: dbResult.ok ? "ok" : "degraded",
    db: dbResult.ok ? "ok" : "error",
    llm,
    version,
    staffTotp: staffTotpHealth(),
    ...providerTermsField(deps.env ?? process.env),
  });

  if (!dbResult.ok) {
    log.warn("health.check_degraded", {
      db: body.db,
      llm: body.llm,
      latencyMs: dbResult.latencyMs,
    });
  }

  return {
    httpStatus: dbResult.ok ? 200 : 503,
    body,
  };
}
