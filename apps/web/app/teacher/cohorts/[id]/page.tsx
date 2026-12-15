import { notFound } from "next/navigation";
import { requirePageRole } from "@/server/auth/page-gate";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";
import { TeacherCohortClient } from "./TeacherCohortClient";

export const dynamic = "force-dynamic";

/** Teacher: class overview and review queue. Parked behind SCHOOL_FEATURES_ENABLED. */
export default async function TeacherCohortPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isSchoolFeaturesEnabled()) notFound();
  await requirePageRole(["teacher", "staff_admin"]);
  const { id } = await params;
  return <TeacherCohortClient cohortId={id} />;
}
