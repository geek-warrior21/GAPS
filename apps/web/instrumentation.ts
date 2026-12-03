/** Runs once when the server starts (Next.js instrumentation hook). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { runtimeEnv } = await import("./server/runtime-policy");
  const { reportIgnoredTestSwitches } = await import("./server/test-switches");
  reportIgnoredTestSwitches(runtimeEnv());
}
