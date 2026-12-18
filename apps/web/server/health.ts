import { getLlmHealthStatus, isRealProvider, readAiEnv, type LlmHealthStatus } from "@gaps/ai";
import { HealthResponseSchema, type HealthResponse } from "@gaps/contracts";
import { checkDatabaseHealth, loadRootEnv, type DatabaseHealthResult } from "@gaps/db";
import { APP_VERSION } from "./env";
import { staffTotpHealth } from "./auth/totp-key";
import { countServerErrorsLastHour } from "./admin/errors";
import { readErrorsDegradedPerHour } from "./errors/recorder";
import { log } from "./log";
import { ensureContentApprovals } from "./content-review/approvals";
import { ALL_CURATED_CONCEPTS } from "./content-review/catalog";
import { curatedConceptHasPractice } from "./content-review/servable";

/** Session 12: how many curated concepts have practice a learner can be served (ops:smoke). */
async function countCuratedPractice(): Promise<{ concepts: number; total: number }> {
  await ensureContentApprovals();
  return {
    concepts: ALL_CURATED_CONCEPTS.filter((c) => curatedConceptHasPractice(c.id)).length,
    total: ALL_CURATED_CONCEPTS.length,
  };
}

export interface HealthDependencies {
  readonly checkDb?: () => Promise<DatabaseHealthResult>;
  readonly countPractice?: () => Promise<{ concepts: number; total: number }>;
  readonly countServerErrorsLastHour?: () => Promise<number>;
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
  let practice: { concepts: number; total: number } | undefined;
  if (dbResult.ok) {
    try {
      practice = await (deps.countPractice ?? countCuratedPractice)();
    } catch {
      practice = undefined;
    }
  }

  const env = deps.env ?? process.env;
  let serverErrorsLastHour = 0;
  if (dbResult.ok) {
    try {
      serverErrorsLastHour = await (deps.countServerErrorsLastHour ?? countServerErrorsLastHour)();
    } catch {
      serverErrorsLastHour = 0;
    }
  }
  const errorThreshold = readErrorsDegradedPerHour(env);
  const degradedByErrors = dbResult.ok && serverErrorsLastHour > errorThreshold;

  const body = HealthResponseSchema.parse({
    status: dbResult.ok && !degradedByErrors ? "ok" : "degraded",
    db: dbResult.ok ? "ok" : "error",
    llm,
    version,
    staffTotp: staffTotpHealth(),
    ...providerTermsField(env),
    ...(practice ? { practice } : {}),
  });

  if (!dbResult.ok || degradedByErrors) {
    log.warn("health.check_degraded", {
      db: body.db,
      llm: body.llm,
      latencyMs: dbResult.latencyMs,
      serverErrorsLastHour,
      errorThreshold,
    });
  }

  return {
    httpStatus: dbResult.ok ? 200 : 503,
    body,
  };
}
