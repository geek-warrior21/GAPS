import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { listAdminPlans } from "@/server/admin/console-service";
import { requireStaffConsole } from "@/server/auth/guard";

export async function GET(req: Request) {
  try {
    const principal = await requireStaffConsole(req);
    const url = new URL(req.url);
    const cohortId = url.searchParams.get("cohortId") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const rawFallback = url.searchParams.get("fallback");
    const fallback = rawFallback === "true" || rawFallback === "false" ? rawFallback : undefined;
    const mode = url.searchParams.get("mode") ?? undefined;
    const rawLimit = url.searchParams.get("limit");
    const limit = rawLimit ? Number.parseInt(rawLimit, 10) : undefined;

    const result = await listAdminPlans(
      principal,
      {
        cohortId,
        status,
        fallback,
        mode,
        limit: Number.isFinite(limit) ? limit : undefined,
      },
      getDb(),
    );
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
