import { requirePageRole } from "@/server/auth/page-gate";
import { ErrorGroupDetailClient } from "./ErrorGroupDetailClient";

export const dynamic = "force-dynamic";

export default async function ConsoleErrorGroupDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  await requirePageRole(["staff_admin"]);
  const { id } = await params;
  return <ErrorGroupDetailClient groupId={id} />;
}
