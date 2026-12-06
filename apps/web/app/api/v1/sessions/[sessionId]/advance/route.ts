import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { recordStepTiming } from "@/server/ops/step-speed";
import { getLearnerAudience, toneForAudience } from "@/server/learn/audience";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { advanceLearningSessionStep } from "@/server/session/engine";

export async function POST(req: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const startedMs = performance.now();
  try {
    const { sessionId } = await params;
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);

    const reflectBody: {
      reflectChoice?: "picture" | "everyday" | "steps" | "example" | "hint";
      reflectConfidence?: "lost" | "getting_there" | "got_it";
    } = {};
    try {
      const parsed = (await req.json()) as Record<string, unknown>;
      if (
        parsed.reflectChoice === "picture" ||
        parsed.reflectChoice === "everyday" ||
        parsed.reflectChoice === "steps" ||
        parsed.reflectChoice === "example" ||
        parsed.reflectChoice === "hint"
      ) {
        reflectBody.reflectChoice = parsed.reflectChoice;
      }
      if (
        parsed.reflectConfidence === "lost" ||
        parsed.reflectConfidence === "getting_there" ||
        parsed.reflectConfidence === "got_it"
      ) {
        reflectBody.reflectConfidence = parsed.reflectConfidence;
      }
    } catch {
      // Optional empty JSON body allowed on advance
    }

    const result = await advanceLearningSessionStep(
      principal.userId,
      sessionId,
      undefined,
      reflectBody,
    );
    const payload = toneForAudience(result, await getLearnerAudience(principal.userId, getDb()));
    // Session 10: answer -> next step, for the step-speed p50/p95 on /console/intel.
    await recordStepTiming(getDb(), "advance", startedMs);
    return NextResponse.json(payload);
  } catch (err) {
    return errorResponse(err);
  }
}
