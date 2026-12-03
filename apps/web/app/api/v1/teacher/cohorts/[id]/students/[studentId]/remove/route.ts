import { handleRemoveStudent } from "@/server/classes/routes";

type Params = { params: Promise<{ id: string; studentId: string }> };

/** Removes a student from the class. Teachers may remove self-joined students. */
export async function POST(req: Request, { params }: Params) {
  const { id, studentId } = await params;
  return handleRemoveStudent(req, id, studentId, "teacher");
}
