import { requirePageRole } from "@/server/auth/page-gate";
import { ReviewQueueClient } from "./ReviewQueueClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Review (staff only): the curated content review queue (Session 12). */
export default async function ConsoleReviewPage() {
  await requirePageRole(["staff_admin"]);
  return <ReviewQueueClient />;
}
