import { requirePageRole } from "@/server/auth/page-gate";
import { PackDetailClient } from "./PackDetailClient";

export const dynamic = "force-dynamic";

/** Pilot Console: one pack — review, promote, quarantine and retire with checker reports. */
export default async function ConsolePackDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePageRole(["staff_admin"]);
  const { id } = await params;
  return <PackDetailClient packId={id} />;
}
