import { NextResponse } from "next/server";
import { AdminPlanSampleRequestSchema } from "@gaps/contracts/plan-ratings";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { samplePlansForReview } from "@/server/intel/plan-ratings";

/** A random set of up to 30 shadow plans for a cohort or for learners without a class, to rate. */
export async function POST(req: Request) {
  try {
    const principal = await requireStaffConsole(req);
    const parsed = AdminPlanSampleRequestSchema.parse(await req.json());
    return NextResponse.json(await samplePlansForReview(principal, parsed, getDb()));
  } catch (err) {
    return errorResponse(err);
  }
}
