import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { solveTurn } from "@/server/solve/chat";
import { getDb } from "@gaps/db";
import { SolveTurnRequestSchema } from "@gaps/contracts";

/** E4.2: confirm the restated question, or send one message, in a Solve With Me thread. */
export async function POST(req: Request, ctx: { params: Promise<{ threadId: string }> }) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const { threadId } = await ctx.params;
    const request = SolveTurnRequestSchema.parse(await req.json().catch(() => ({})));
    const result = await solveTurn({
      studentId: principal.userId,
      threadId,
      request,
      db: getDb(),
    });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
