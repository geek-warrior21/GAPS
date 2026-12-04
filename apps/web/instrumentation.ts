/** Runs once when the server starts (Next.js instrumentation hook). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { runtimeEnv } = await import("./server/runtime-policy");
  const { reportIgnoredTestSwitches } = await import("./server/test-switches");
  reportIgnoredTestSwitches(runtimeEnv());
  // E2 = A: refuse to run a writer and checker from one model family; log it once at start-up.
  const { checkModelPair } = await import("@gaps/ai");
  const pair = checkModelPair(process.env);
  if (!pair.ok) {
    const { reportSameFamilyPair } = await import("./server/ai/gateway");
    reportSameFamilyPair(pair.writerFamily);
  }
}
