import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { assertCanAccessStudent, requirePrincipal } from "@/server/auth/guard";
import { loadTeacherScope } from "@/server/classes/teacher-scope";
import { resolveLearnerSchool } from "@/server/classes/school";
import { createStudentRepo, getDb } from "@gaps/db";
import messages from "@/messages/en.json" with { type: "json" };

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
      // Class join amendment: a teacher sees school-subject concepts only. A school concept shows
      // all its evidence (status is per concept, whichever world earned it).
      if (
        principal.role === "teacher" &&
        !(await loadTeacherScope([queryStudentId], db)).isSchoolConcept(conceptId)
      ) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Concept not found" } },
          { status: 404 },
        );
      }
    }

    const repo = createStudentRepo(targetStudentId, db);
    const [belief, practiceRow, allAttempts, targetRows] = await Promise.all([
      repo.getConceptBelief(conceptId),
      repo.getPracticeStatus(conceptId),
      repo.getAllAttempts(),
      resolveLearnerSchool(targetStudentId, db),
    ]);
    // D-I4: the "Why this status?" line differs for class learners and learners without a class.
    const targetHasClass = Boolean(targetRows.cohortId);

    const conceptAttempts = allAttempts
      .filter((a) => a.conceptId === conceptId && a.evidenceGrade === "E1")
      .map((a) => ({
        id: a.id,
        at: a.createdAt.toISOString(),
        outcome: a.outcome,
        assistanceLevel: a.assistanceLevel,
        tryNo: a.tryNo,
        rawAnswer: a.rawAnswer,
        misconceptionId: a.misconceptionId,
      }));

    const practiceAttempts = allAttempts
      .filter((a) => a.conceptId === conceptId && a.evidenceGrade === "E2")
      .map((a) => ({
        id: a.id,
        at: a.createdAt.toISOString(),
        outcome: a.outcome,
        assistanceLevel: a.assistanceLevel,
        tryNo: a.tryNo,
        evidenceGrade: a.evidenceGrade,
        contentTier: a.contentTier,
        mode: a.mode,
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
      practiceStatus: practiceRow?.status ?? "unexplored",
      practiceNotice: targetHasClass
        ? messages.map.whyPracticeClass
        : messages.map.whyPracticeNoClass,
      practiceAttempts,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
