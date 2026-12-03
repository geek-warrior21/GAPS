import { NextResponse } from "next/server";
import { AdminCohortListResponseSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { listOrgCohorts } from "@/server/classes/membership";

/** GET /api/v1/admin/cohorts: Pilot Console class list for the staff member's organisation. */
export async function GET(req: Request) {
  try {
    const principal = await requireStaffConsole(req);
    return NextResponse.json(AdminCohortListResponseSchema.parse(await listOrgCohorts(principal)));
  } catch (err) {
    return errorResponse(err);
  }
}
