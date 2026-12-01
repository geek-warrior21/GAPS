import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { extractItemViewFromStep } from "@/server/intel/runtime-helper";
import { createStudentRepo, getDb } from "@gaps/db";
import { auditForeignSessionRequest } from "@/server/auth/access-audit";

export async function GET(req: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params;
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);

    const url = new URL(req.url);
    const wantsLegacy = url.searchParams.get("legacy") === "1";

    const db = getDb();
    const repo = createStudentRepo(principal.userId, db);
    const session = await repo.getSession(sessionId);

    if (!session) {
      await auditForeignSessionRequest(principal.userId, sessionId, db);
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Session not found" } },
        { status: 404 },
      );
    }

    const counters = (session.counters as Record<string, unknown> | null) ?? {};
    const lessonId =
      session.mode === "lesson" && typeof counters.lessonId === "string" ? counters.lessonId : null;

    let returnedStep = session.currentStep as Record<string, unknown> | null;
    if (wantsLegacy && returnedStep && returnedStep.kind === "screen") {
      const legacyItem = extractItemViewFromStep(returnedStep);
      if (legacyItem) {
        returnedStep = {
          kind: "item",
          stepSeq: session.stepSeq,
          context: session.mode === "review" ? "review" : "learn",
          item: legacyItem,
          help: ["hint", "explain", "worked_example"],
        };
      }
    }

    return NextResponse.json({
      session: {
        id: session.id,
        studentId: session.studentId,
        mode: session.mode,
        focusConceptId: session.focusConceptId,
        lessonId,
        status: session.status,
        budgetS: session.budgetS,
        stepSeq: session.stepSeq,
        startedAt: session.startedAt.toISOString(),
        endedAt: session.endedAt?.toISOString() ?? null,
      },
      step: returnedStep,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
