import { requirePageRole } from "@/server/auth/page-gate";
import { LibraryConsoleClient } from "./LibraryConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Library (staff only): Content Standard v2 library batch generation. */
export default async function ConsoleLibraryPage() {
  await requirePageRole(["staff_admin"]);
  return <LibraryConsoleClient />;
}
