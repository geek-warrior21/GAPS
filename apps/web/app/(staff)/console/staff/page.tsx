import { requirePageRole } from "@/server/auth/page-gate";
import { StaffConsoleClient } from "./StaffConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Staff (staff only): authenticator resets (Session 12). */
export default async function ConsoleStaffPage() {
  await requirePageRole(["staff_admin"]);
  return <StaffConsoleClient />;
}
