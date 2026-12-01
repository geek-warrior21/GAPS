import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { getAdminPlanDetail } from "@/server/admin/console-service";
import { requireStaffConsole } from "@/server/auth/guard";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const principal = await requireStaffConsole(req);
    const result = await getAdminPlanDetail(principal, id, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
