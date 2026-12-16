import { requirePageRole } from "@/server/auth/page-gate";
import { PilotConsoleClient } from "./PilotConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Pilot (staff only): weekly pilot basics and method-1.0 indicators (zero PII). */
export default async function ConsolePilotPage() {
  await requirePageRole(["staff_admin"]);
  return <PilotConsoleClient />;
}
