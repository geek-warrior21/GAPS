import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { getAdminIntelMetrics } from "@/server/admin/console-service";
import { requireStaffConsole } from "@/server/auth/guard";

export async function GET(req: Request) {
  try {
    const principal = await requireStaffConsole(req);
    const result = await getAdminIntelMetrics(principal, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
