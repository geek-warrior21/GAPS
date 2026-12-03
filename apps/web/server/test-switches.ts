import { ignoredTestSwitches, type SwitchEnv } from "@gaps/contracts/runtime-switches";
import { log } from "./log";

let reported = false;

/**
 * Logs one error, once per process, naming the test switches this production server ignores.
 * The switches are ignored where they are read (see @gaps/contracts/runtime-switches); this log
 * only tells the operator that a test setting reached a real deployment.
 */
export function reportIgnoredTestSwitches(
  env: SwitchEnv,
  logger: Pick<typeof log, "error"> = log,
): readonly string[] {
  const ignored = ignoredTestSwitches(env);
  if (ignored.length > 0 && !reported) {
    reported = true;
    logger.error("runtime.test_switches_ignored", { switches: ignored });
  }
  return ignored;
}

/** Test seam: lets a unit test observe the once-per-process log again. */
export function resetTestSwitchReportForTests(): void {
  reported = false;
}
