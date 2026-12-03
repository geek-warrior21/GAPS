import { handleGetInvite, handlePostInvite } from "@/server/classes/routes";

type Params = { params: Promise<{ id: string }> };

/** The class's invite code, join link, joining switch and member count. */
export async function GET(req: Request, { params }: Params) {
  return handleGetInvite(req, (await params).id, "teacher");
}

/** { action: "enable" | "disable" | "rotate" }. Rotating never changes the PIN sign-in code. */
export async function POST(req: Request, { params }: Params) {
  return handlePostInvite(req, (await params).id, "teacher");
}
