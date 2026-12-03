import { handleRemoveStudent } from "@/server/classes/routes";

type Params = { params: Promise<{ id: string; studentId: string }> };

/** Removes a student from the class. Staff may also remove provisioned students. */
export async function POST(req: Request, { params }: Params) {
  const { id, studentId } = await params;
  return handleRemoveStudent(req, id, studentId, "staff");
}
