import { pathToFileURL } from "node:url";
import { closeSqlClients, getDb, loadRootEnv } from "@gaps/db";
import { log } from "../log";
import { getWorkerConcurrency, runWorkerBatch } from "./jobs";
import { ensureTrustNightlyScheduled } from "./trust-eval";
import { ensureTopicRegateScheduled } from "../explore/regate";
import { abandonIdleSessions } from "../session/pending-tries";

/** Standalone intel job worker entrypoint respecting `INTEL_WORKER_CONCURRENCY`. */
export async function runIntelWorkerOnce(): Promise<number> {
  loadRootEnv();
  const db = getDb();
  const concurrency = getWorkerConcurrency();
  // The nightly trust run (E1.3) re-queues itself; this seeds it if the queue has none.
  await ensureTrustNightlyScheduled(db);
  // E3.2: a changed topic gate prompt re-gates every live generated topic (idempotent per day).
  await ensureTopicRegateScheduled(db);
  // The session timeout: idle sessions end, and their pending tries count (pending-tries.ts).
  await abandonIdleSessions(db);
  const res = await runWorkerBatch(db, { concurrency });
  log.info("intel.worker.batch_done", {
    concurrency,
    processedCount: res.processedCount,
  });
  return res.processedCount;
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
