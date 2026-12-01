import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { assertCanAccessStudent, requirePrincipal } from "@/server/auth/guard";
import { createStudentRepo, getDb } from "@gaps/db";

export async function GET(req: Request, { params }: { params: Promise<{ conceptId: string }> }) {
  try {
    const { conceptId } = await params;
    const principal = await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    const db = getDb();

    const url = new URL(req.url);
    const queryStudentId = url.searchParams.get("studentId");

    let targetStudentId: string;
    if (principal.role === "student") {
      if (queryStudentId && queryStudentId !== principal.userId) {
        // SPEC §26 S9: never confirm that another learner exists.
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Student not found" } },
          { status: 404 },
        );
      }
      targetStudentId = principal.userId;
    } else {
      if (!queryStudentId) {
        return NextResponse.json(
          { error: { code: "VALIDATION_ERROR", message: "studentId query parameter is required" } },
          { status: 400 },
        );
      }
      await assertCanAccessStudent(principal, queryStudentId, db);
      targetStudentId = queryStudentId;
    }

    const repo = createStudentRepo(targetStudentId, db);
    const belief = await repo.getConceptBelief(conceptId);
    const allAttempts = await repo.getAllAttempts();

    const conceptAttempts = allAttempts
      .filter((a) => a.conceptId === conceptId)
      .map((a) => ({
        id: a.id,
        at: a.createdAt.toISOString(),
        outcome: a.outcome,
        assistanceLevel: a.assistanceLevel,
        tryNo: a.tryNo,
        rawAnswer: a.rawAnswer,
        misconceptionId: a.misconceptionId,
      }));

    return NextResponse.json({
      conceptId,
      status: belief?.status ?? "not_assessed",
      reliability: belief?.reliability ?? "missing",
      demonstratedAt: belief?.demonstratedAt?.toISOString() ?? null,
      retainedAt: belief?.retainedAt?.toISOString() ?? null,
      firstNeedsSupportAt: belief?.firstNeedsSupportAt?.toISOString() ?? null,
      independentN: belief?.independentN ?? 0,
      independentCorrectN: belief?.independentCorrectN ?? 0,
      attempts: conceptAttempts,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
