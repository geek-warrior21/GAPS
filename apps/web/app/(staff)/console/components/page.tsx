import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { verifySessionToken } from "@/server/auth/session";
import { ComponentsConsoleClient } from "./ComponentsConsoleClient";

export const dynamic = "force-dynamic";

/**
 * Pilot Console: /console/components renders every registered UI component across
 * every fixture via <Screen />. Gated strictly to authenticated staff_admin callers.
 */
export default async function ConsoleComponentsPage() {
  const token = (await cookies()).get("gaps_session")?.value;
  if (!token) {
    notFound();
  }
  const principal = await verifySessionToken(token);
  if (!principal || principal.role !== "staff_admin") {
    notFound();
  }

  return <ComponentsConsoleClient />;
}
