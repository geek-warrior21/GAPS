import { requirePageRole } from "@/server/auth/page-gate";
import { CatalogConsoleClient } from "./CatalogConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console: /console/catalog — staff only (Session 15). */
export default async function ConsoleCatalogPage() {
  await requirePageRole(["staff_admin"]);
  return <CatalogConsoleClient />;
}
