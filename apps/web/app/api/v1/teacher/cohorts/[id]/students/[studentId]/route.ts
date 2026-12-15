import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { getTeacherStudentDetail } from "@/server/teacher/service";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; studentId: string }> },
) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    const { id, studentId } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const result = await getTeacherStudentDetail(principal, id, studentId, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
