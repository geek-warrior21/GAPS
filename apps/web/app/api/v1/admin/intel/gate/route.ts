import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { getAdminIntelGate } from "@/server/admin/console-service";
import { requireStaffConsole } from "@/server/auth/guard";

export async function GET(req: Request) {
  try {
    const principal = await requireStaffConsole(req);
    const url = new URL(req.url);
    const cohortId = url.searchParams.get("cohortId") ?? undefined;
    const result = await getAdminIntelGate(principal, cohortId, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
