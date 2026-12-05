import { NextResponse } from "next/server";
import { AdminPlanRatingRequestSchema } from "@gaps/contracts/plan-ratings";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { ratePlan } from "@/server/intel/plan-ratings";

/** Staff rate a plan against the §A17 rubric (gate line 4). The latest rating per staff member counts. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const principal = await requireStaffConsole(req);
    const parsed = AdminPlanRatingRequestSchema.parse(await req.json());
    return NextResponse.json(await ratePlan(principal, id, parsed, getDb()));
  } catch (err) {
    return errorResponse(err);
  }
}
