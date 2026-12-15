import { notFound } from "next/navigation";
import { requirePageRole } from "@/server/auth/page-gate";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";
import { TeacherHomeClient } from "./TeacherHomeClient";

export const dynamic = "force-dynamic";

/** Teacher: my classes. Parked behind SCHOOL_FEATURES_ENABLED for the individual pilot. */
export default async function TeacherHomePage() {
  if (!isSchoolFeaturesEnabled()) notFound();
  await requirePageRole(["teacher", "staff_admin"]);
  return <TeacherHomeClient />;
}
