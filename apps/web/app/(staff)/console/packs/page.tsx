import { requirePageRole } from "@/server/auth/page-gate";
import { PacksConsoleClient } from "./PacksConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console: /console/packs — staff only. */
export default async function ConsolePacksPage() {
  await requirePageRole(["staff_admin"]);
  return <PacksConsoleClient />;
}
