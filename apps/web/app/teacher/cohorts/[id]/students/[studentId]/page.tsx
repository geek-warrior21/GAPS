import { requirePageRole } from "@/server/auth/page-gate";
import { TeacherStudentClient } from "./TeacherStudentClient";

export const dynamic = "force-dynamic";

/** Teacher: one learner's timeline, with "Why this lesson?" (plan intent and moves used). */
export default async function TeacherStudentPage({
  params,
}: {
  params: Promise<{ id: string; studentId: string }>;
}) {
  await requirePageRole(["teacher", "staff_admin"]);
  const { id, studentId } = await params;
  return <TeacherStudentClient cohortId={id} studentId={studentId} />;
}
