import { NextResponse } from "next/server";
import { SubmitAttemptRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { recordStepTiming } from "@/server/ops/step-speed";
import { getLearnerAudience, toneForAudience } from "@/server/learn/audience";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { processSessionAttempt } from "@/server/session/engine";

export async function POST(req: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const startedMs = performance.now();
  try {
    const { sessionId } = await params;
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);

    const body: unknown = await req.json();
    const parsed = SubmitAttemptRequestSchema.parse(body);

    const result = await processSessionAttempt(principal.userId, sessionId, parsed);
    const payload = toneForAudience(result, await getLearnerAudience(principal.userId, getDb()));
    // Session 10: answer -> next step, for the step-speed p50/p95 on /console/intel.
    await recordStepTiming(getDb(), "attempt", startedMs);
    return NextResponse.json(payload);
  } catch (err) {
    return errorResponse(err);
  }
}
