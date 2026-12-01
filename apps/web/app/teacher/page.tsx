import { requirePageRole } from "@/server/auth/page-gate";
import { TeacherHomeClient } from "./TeacherHomeClient";

export const dynamic = "force-dynamic";

/** Teacher: my classes. */
export default async function TeacherHomePage() {
  await requirePageRole(["teacher", "staff_admin"]);
  return <TeacherHomeClient />;
}
