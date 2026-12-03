import { handleClassCodeRequest } from "@/server/classes/routes";

/** Preview a class from its invite code. Changes nothing. */
export async function POST(req: Request) {
  return handleClassCodeRequest(req, "lookup");
}
