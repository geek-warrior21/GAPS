import { NextResponse } from "next/server";
import { SubmitAttemptRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { getLearnerAudience, toneForAudience } from "@/server/learn/audience";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { processSessionAttempt } from "@/server/session/engine";

export async function POST(req: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params;
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);

    const body: unknown = await req.json();
    const parsed = SubmitAttemptRequestSchema.parse(body);

    const result = await processSessionAttempt(principal.userId, sessionId, parsed);
    return NextResponse.json(
      toneForAudience(result, await getLearnerAudience(principal.userId, getDb())),
    );
  } catch (err) {
    return errorResponse(err);
  }
}
