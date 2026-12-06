import { pathToFileURL } from "node:url";
import { closeSqlClients, getDb, loadRootEnv } from "@gaps/db";
import { log } from "../log";
import { runTick } from "../ops/tick";

/**
 * Standalone worker entrypoint: one tick (the same pass as POST /api/ops/tick and the in-process
 * worker, server/ops/tick.ts), with `INTEL_WORKER_CONCURRENCY` parallel job loops.
 */
export async function runIntelWorkerOnce(): Promise<number> {
  loadRootEnv();
  const res = await runTick({ db: getDb() });
  log.info("intel.worker.batch_done", { processedCount: res.jobsRun });
  return res.jobsRun;
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  runIntelWorkerOnce()
    .then(async (count) => {
      process.stdout.write(`✓ Intel worker processed ${count} job(s).\n`);
      await closeSqlClients();
      process.exitCode = 0;
    })
    .catch(async (err: unknown) => {
      log.error("intel.worker.error", {
        error: err instanceof Error ? err.message : String(err),
      });
      await closeSqlClients();
      process.exitCode = 1;
    });
}
