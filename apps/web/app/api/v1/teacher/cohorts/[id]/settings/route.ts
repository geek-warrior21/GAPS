import { handleGetClassSettings, handlePostClassSettings } from "@/server/classes/routes";

type Params = { params: Promise<{ id: string }> };

/** Session 16 (A1): the class settings a teacher can change ({ under13TypedTopics }). */
export async function GET(req: Request, { params }: Params) {
  return handleGetClassSettings(req, (await params).id, "teacher");
}

/** { under13TypedTopics: boolean }. Audit-logged. */
export async function POST(req: Request, { params }: Params) {
  return handlePostClassSettings(req, (await params).id, "teacher");
}
