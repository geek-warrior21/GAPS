import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { resumeProviderCredit } from "@/server/ai/budget";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

/**
 * Pilot Console (Session 14): "Credit added, resume now". Clears the pause a 402 (provider credit
 * used up) caused, at once. Staff only; audit-logged; 409 when nothing is paused.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const result = await resumeProviderCredit(getDb(), { actorId: principal.userId });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
