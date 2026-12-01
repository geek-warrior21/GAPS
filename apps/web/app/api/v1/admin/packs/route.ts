import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { listAdminPacks } from "@/server/admin/console-service";
import { requireStaffConsole } from "@/server/auth/guard";

export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    const url = new URL(req.url);
    const reviewStatus = url.searchParams.get("reviewStatus") ?? undefined;
    const tier = url.searchParams.get("tier") ?? undefined;
    const q = url.searchParams.get("q") ?? undefined;

    const result = await listAdminPacks({ reviewStatus, tier, q }, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
