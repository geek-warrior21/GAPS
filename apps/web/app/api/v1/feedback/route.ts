import { NextResponse } from "next/server";
import { CreateFeedbackRequestSchema, CreateFeedbackResponseSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { submitLearnerFeedback } from "@/server/feedback";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";

/** POST /api/v1/feedback: stores a learner's rating + optional note (note is never logged or sent to AI). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    const input = CreateFeedbackRequestSchema.parse(await req.json().catch(() => null));
    const result = await submitLearnerFeedback(principal.userId, input);
    log.info("feedback.submitted", { rating: input.rating, route: input.route });
    return NextResponse.json(CreateFeedbackResponseSchema.parse({ ok: true, id: result.id }), {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
