import { requirePageRole } from "@/server/auth/page-gate";
import { PlansConsoleClient } from "./PlansConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console: /console/plans — staff only. */
export default async function ConsolePlansPage() {
  await requirePageRole(["staff_admin"]);
  return <PlansConsoleClient />;
}
