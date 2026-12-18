import { recordErrorBackground } from "../errors/recorder";
import { log } from "../log";
import { runTick } from "./tick";

export type WorkerMode = "inprocess" | "off";

/** WORKER_MODE: `inprocess` runs background work inside the web process while it is awake. */
export function readWorkerMode(env: Readonly<Record<string, string | undefined>>): WorkerMode {
  return env.WORKER_MODE?.trim() === "inprocess" ? "inprocess" : "off";
}

/** Seconds between in-process passes (WORKER_INTERVAL_SECONDS, 15–3600, default 60). */
export function readWorkerIntervalMs(env: Readonly<Record<string, string | undefined>>): number {
  const raw = Number.parseInt(env.WORKER_INTERVAL_SECONDS ?? "", 10);
  const seconds = Number.isFinite(raw) ? Math.min(3600, Math.max(15, raw)) : 60;
  return seconds * 1000;
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

/**
 * Session 10: while the app is awake the worker runs inside the web process, one pass at a time
 * (a pass still running when the next is due is skipped). The hPanel cron tick covers the time
 * the process is stopped; overlapping passes are safe (see runTick).
 */
export function startInProcessWorker(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (timer || readWorkerMode(env) !== "inprocess") return false;
  const intervalMs = readWorkerIntervalMs(env);
  timer = setInterval(() => {
    if (running) return;
    running = true;
    runTick()
      .catch((err: unknown) => {
        log.error("ops.worker.pass_failed", {
          error: err instanceof Error ? err.message : String(err),
        });
        recordErrorBackground({
          source: "server",
          error: err,
          route: "/ops/inprocess-worker",
          method: "TICK",
          statusCode: 500,
          role: "staff",
        });
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref?.();
  log.info("ops.worker.started", { mode: "inprocess", intervalMs });
  return true;
}

export function stopInProcessWorker(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
