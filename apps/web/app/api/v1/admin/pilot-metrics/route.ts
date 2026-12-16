import { NextResponse } from "next/server";
import { PilotMetricsResponseSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { getOrRefreshPilotMetrics } from "@/server/admin/pilot-metrics";
import { requireStaffConsole } from "@/server/auth/guard";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/pilot-metrics: staff-only pilot basics & method-1.0 M1-M6 per knowledgeType (no PII). */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get("refresh") === "1";
    const metrics = await getOrRefreshPilotMetrics({ forceRefresh });
    return NextResponse.json(PilotMetricsResponseSchema.parse(metrics), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
