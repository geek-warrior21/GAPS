import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { createStudentRepo, getDb } from "@gaps/db";
import { auditForeignSessionRequest } from "@/server/auth/access-audit";
import { getLearnerAudience, toneForAudience } from "@/server/learn/audience";

export async function GET(req: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params;
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);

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

    const returnedStep = session.currentStep as Record<string, unknown> | null;

    return NextResponse.json(
      toneForAudience(
        {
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
        },
        await getLearnerAudience(principal.userId, db),
      ),
    );
  } catch (err) {
    return errorResponse(err);
  }
}
