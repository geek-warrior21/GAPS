import { requirePageRole } from "@/server/auth/page-gate";
import { APP_VERSION } from "@/server/env";
import { ErrorsConsoleClient } from "./ErrorsConsoleClient";

export const dynamic = "force-dynamic";

/** Pilot Console > Errors (staff only): scrubbed server and browser error groups. */
export default async function ConsoleErrorsPage() {
  await requirePageRole(["staff_admin"]);
  return <ErrorsConsoleClient defaultVersion={APP_VERSION} />;
}
