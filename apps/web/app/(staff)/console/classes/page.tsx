import { requirePageRole } from "@/server/auth/page-gate";
import { ClassesConsoleClient } from "./ClassesConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Classes (staff only): invite codes and members for each class. */
export default async function ConsoleClassesPage() {
  await requirePageRole(["staff_admin"]);
  return <ClassesConsoleClient />;
}
