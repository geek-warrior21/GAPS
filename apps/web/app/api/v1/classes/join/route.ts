import { handleClassCodeRequest } from "@/server/classes/routes";

/** Join a class with its invite code (learners who signed up with email or Google). */
export async function POST(req: Request) {
  return handleClassCodeRequest(req, "join");
}
