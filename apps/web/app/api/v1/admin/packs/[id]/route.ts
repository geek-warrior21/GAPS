import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { getAdminPackDetail } from "@/server/admin/console-service";
import { requireStaffConsole } from "@/server/auth/guard";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await requireStaffConsole(req);
    const result = await getAdminPackDetail(id, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
