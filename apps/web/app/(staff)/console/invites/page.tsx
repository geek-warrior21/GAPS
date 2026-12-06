import { requirePageRole } from "@/server/auth/page-gate";
import { InvitesConsoleClient } from "./InvitesConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Invites (staff only): sign-up invite codes (Session 10). */
export default async function ConsoleInvitesPage() {
  await requirePageRole(["staff_admin"]);
  return <InvitesConsoleClient />;
}
