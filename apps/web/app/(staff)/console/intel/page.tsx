import { requirePageRole } from "@/server/auth/page-gate";
import { IntelConsoleClient } from "./IntelConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console: /console/intel — §A17 metrics, modes, Explore flags, catalog. Staff only. */
export default async function ConsoleIntelPage() {
  await requirePageRole(["staff_admin"]);
  return <IntelConsoleClient />;
}
