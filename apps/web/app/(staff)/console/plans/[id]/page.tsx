import { requirePageRole } from "@/server/auth/page-gate";
import { PlanDetailClient } from "./PlanDetailClient";

export const dynamic = "force-dynamic";

/** Pilot Console: one plan — snapshot, plan, validation, rendered screens, what happened. */
export default async function ConsolePlanDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePageRole(["staff_admin"]);
  const { id } = await params;
  return <PlanDetailClient planId={id} />;
}
