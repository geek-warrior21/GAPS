import { afterEach, beforeEach } from "vitest";
import { startLockWatchdog } from "@gaps/db";

/**
 * Any test still running after 60 s dumps pg_stat_activity and pg_locks to stderr (and again each
 * further minute), so a test stuck behind a lock shows who holds it.
 */
let stop: (() => Promise<void>) | null = null;

beforeEach((ctx) => {
  stop = startLockWatchdog({ label: `${ctx.task.file?.name ?? "?"} > ${ctx.task.name}` });
});

afterEach(async () => {
  await stop?.();
  stop = null;
});
