import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { listTeacherFlags } from "@/server/teacher/service";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

export async function GET(req: Request) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const url = new URL(req.url);
    const rawStatus = url.searchParams.get("status");
    const status =
      rawStatus === "open" || rawStatus === "resolved" || rawStatus === "all"
        ? rawStatus
        : undefined;
    const kind = url.searchParams.get("kind") ?? undefined;
    const cohortId = url.searchParams.get("cohortId") ?? undefined;

    const result = await listTeacherFlags(principal, { status, kind, cohortId }, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
