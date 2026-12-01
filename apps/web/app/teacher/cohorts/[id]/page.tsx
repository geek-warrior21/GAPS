import { requirePageRole } from "@/server/auth/page-gate";
import { TeacherCohortClient } from "./TeacherCohortClient";

export const dynamic = "force-dynamic";

/** Teacher: class overview and review queue (content disputes for this class). */
export default async function TeacherCohortPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageRole(["teacher", "staff_admin"]);
  const { id } = await params;
  return <TeacherCohortClient cohortId={id} />;
}
