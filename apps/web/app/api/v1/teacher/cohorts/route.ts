import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { listTeacherCohorts } from "@/server/teacher/service";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const result = await listTeacherCohorts(principal, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
