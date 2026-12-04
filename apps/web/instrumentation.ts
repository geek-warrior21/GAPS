/** Runs once when the server starts (Next.js instrumentation hook). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { runtimeEnv } = await import("./server/runtime-policy");
  const { reportIgnoredTestSwitches } = await import("./server/test-switches");
  reportIgnoredTestSwitches(runtimeEnv());
  // E2 = A: refuse to run a writer and checker from one model family; log it once at start-up.
  const { checkModelPair, readAiEnv } = await import("@gaps/ai");
  // E2.3 (H6): AI_ZDR_CONFIRMED set for ISOQUANT without confirmed written terms is ignored.
  const ai = readAiEnv(process.env);
  if (ai.provider === "isoquant" && process.env.AI_ZDR_CONFIRMED === "true" && !ai.zdrConfirmed) {
    const { log } = await import("./server/log");
    log.error("ai.provider_terms_unconfirmed", { provider: ai.provider });
  }
  const pair = checkModelPair(process.env);
  if (!pair.ok) {
    const { reportSameFamilyPair } = await import("./server/ai/gateway");
    reportSameFamilyPair(pair.writerFamily);
  }
}
