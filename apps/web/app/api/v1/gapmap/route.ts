import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { assertCanAccessStudent, requirePrincipal } from "@/server/auth/guard";
import { getGapMapData } from "@/server/session/engine";
import { getDb } from "@gaps/db";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    const url = new URL(req.url);
    const queryStudentId = url.searchParams.get("studentId");

    let targetStudentId: string;
    if (principal.role === "student") {
      if (queryStudentId && queryStudentId !== principal.userId) {
        return NextResponse.json(
          { error: { code: "FORBIDDEN", message: "Access denied" } },
          { status: 403 },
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
      await assertCanAccessStudent(principal, queryStudentId, getDb());
      targetStudentId = queryStudentId;
    }

    const gapMap = await getGapMapData(targetStudentId);
    return NextResponse.json(gapMap);
  } catch (err) {
    return errorResponse(err);
  }
}
