import { requirePageRole } from "@/server/auth/page-gate";
import { FeedbackConsoleClient } from "./FeedbackConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Feedback (staff only): learner ratings and optional notes. */
export default async function ConsoleFeedbackPage() {
  await requirePageRole(["staff_admin"]);
  return <FeedbackConsoleClient />;
}
