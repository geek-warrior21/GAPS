import type { Instrumentation } from "next";

/** Runs once when the server starts (Next.js instrumentation hook). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { runtimeEnv } = await import("./server/runtime-policy");
  // Session 10: a production server never starts with a missing or placeholder secret.
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    const { productionEnvRefusal } = await import("./server/ops/production-env");
    const problems = productionEnvRefusal(runtimeEnv());
    if (problems.length > 0) {
      const { log } = await import("./server/log");
      log.error("runtime.production_env_refused", { problems });
      process.stderr.write(
        `Gaps will not start: ${problems.map((p) => `${p.key} ${p.reason}`).join(", ")}. See .env.production.example.\n`,
      );
      process.exit(1);
    }
  }
  const { reportIgnoredTestSwitches } = await import("./server/test-switches");
  reportIgnoredTestSwitches(runtimeEnv());
  // E2 = A: refuse to run a writer and checker from one model family; log it once at start-up.
  const { checkModelPair, isRealProvider, readAiEnv } = await import("@gaps/ai");
  // H6: a real provider without confirmed written terms gets no learner data; say so at start-up.
  const ai = readAiEnv(process.env);
  if (isRealProvider(ai.provider) && !ai.zdrConfirmed) {
    const { log } = await import("./server/log");
    log.error("ai.provider_terms_unconfirmed", { provider: ai.provider });
  }
  // Session 11: what the founders recorded about the provider's terms (no secrets), at start-up.
  if (isRealProvider(ai.provider)) {
    const { readProviderTerms } = await import("@gaps/ai");
    const terms = readProviderTerms(process.env);
    const { log } = await import("./server/log");
    log.info("ai.provider_terms", {
      provider: terms.provider,
      confirmed: ai.zdrConfirmed,
      confirmedOn: terms.confirmedOn,
      privacyPolicyUrl: terms.privacyPolicyUrl,
      policyCheckedOn: terms.policyCheckedOn,
    });
  }
  // Session 11: prices are USD per million tokens now; the old INR price settings are ignored.
  const retiredPrices = Object.keys(process.env).filter((k) =>
    /^LLM_PRICE_(?:(?:WRITER|CHECKER)_)?(?:IN|OUT)_PER_MTOK_INR$/.test(k),
  );
  if (retiredPrices.length > 0) {
    const { log } = await import("./server/log");
    log.warn("ai.retired_price_settings_ignored", {
      settings: retiredPrices,
      note: "Set LLM_PRICE_<WRITER|CHECKER>_<INPUT|CACHED_INPUT|OUTPUT>_USD_PER_MTOK and USD_INR",
    });
  }
  if (process.env.AI_ZDR_CONFIRMED || process.env.AI_DPA_NO_RETENTION) {
    const { log } = await import("./server/log");
    log.warn("ai.retired_switch_ignored", {
      note: "AI_ZDR_CONFIRMED and AI_DPA_NO_RETENTION are ignored; set PROVIDER_TERMS_*",
    });
  }
  // Session 11: a reasoning effort a role's model does not take (production refuses above).
  const { reasoningEffortProblems } = await import("@gaps/ai");
  const effortProblems = reasoningEffortProblems(process.env);
  if (effortProblems.length > 0) {
    const { log } = await import("./server/log");
    log.error("ai.reasoning_effort_invalid", {
      settings: effortProblems.map((p) => ({ key: p.key, value: p.value, family: p.family })),
    });
  }
  const pair = checkModelPair(process.env);
  if (!pair.ok) {
    const { reportSameFamilyPair } = await import("./server/ai/gateway");
    reportSameFamilyPair(pair.writerFamily);
  }
  // Session 10: background work inside the web process while it is awake (WORKER_MODE=inprocess).
  const { startInProcessWorker } = await import("./server/ops/inprocess-worker");
  startInProcessWorker(process.env);
}

function isNextControlFlowError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const digest = (err as { digest?: unknown }).digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") ||
      digest.startsWith("NEXT_NOT_FOUND") ||
      digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"))
  );
}

function extractSessionToken(cookieHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith("gaps_session=")) {
      return trimmed.slice("gaps_session=".length).trim() || null;
    }
  }
  return null;
}

/** Next.js server request error hook: captures unhandled errors in RSC, routes, and middleware. */
export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (isNextControlFlowError(err)) return;

  let role: "learner" | "staff" | "signed_out" = "signed_out";
  try {
    const token = extractSessionToken(request.headers.cookie);
    if (token) {
      const { verifySessionToken } = await import("./server/auth/session");
      const principal = await verifySessionToken(token);
      if (principal?.role === "student") role = "learner";
      else if (principal?.role === "staff_admin" || principal?.role === "teacher") role = "staff";
    }
  } catch {
    role = "signed_out";
  }

  const uaRaw = request.headers["user-agent"];
  const userAgent = Array.isArray(uaRaw) ? uaRaw[0] : uaRaw;
  const { recordErrorBackground } = await import("./server/errors/recorder");
  recordErrorBackground({
    source: "server",
    error: err,
    route: request.path,
    method: request.method,
    statusCode: 500,
    role,
    userAgent: userAgent ?? null,
  });
};
