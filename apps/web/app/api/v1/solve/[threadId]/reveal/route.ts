import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { revealSolve } from "@/server/solve/chat";
import { getDb } from "@gaps/db";

/** E4.2: "Show me the answer", only once the reveal policy allows it. */
export async function POST(req: Request, ctx: { params: Promise<{ threadId: string }> }) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const { threadId } = await ctx.params;
    const result = await revealSolve({ studentId: principal.userId, threadId, db: getDb() });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
