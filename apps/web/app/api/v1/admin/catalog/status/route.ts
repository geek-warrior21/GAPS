import { NextResponse } from "next/server";
import { AdminCatalogCoverageResponseSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { catalogCoverage } from "@/server/catalog/console";

export const dynamic = "force-dynamic";

/** Session 15: /console/catalog coverage (planned, built, failed, cost, questions, reviews). */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    return NextResponse.json(AdminCatalogCoverageResponseSchema.parse(await catalogCoverage()), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
