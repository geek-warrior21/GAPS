import {
  backfillGeneratedEvidenceAndReplay as runBackfillE2,
  type BackfillE2Summary,
  type DbClient,
} from "@gaps/db";
import { log } from "../log";

export type { BackfillE2Summary };

/** Runs the idempotent E2 evidence backfill and E1-only belief replay via the app logger. */
export async function backfillGeneratedEvidenceAndReplay(db: DbClient): Promise<BackfillE2Summary> {
  return runBackfillE2(db, (entry) => {
    log.info("intel.i4_e2_backfill", entry);
  });
}
