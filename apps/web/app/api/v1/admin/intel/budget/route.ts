import { NextResponse } from "next/server";
import { RaiseAiBudgetRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { raiseMonthlyCap } from "@/server/ai/budget";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

/** Pilot Console: raise the monthly AI budget cap (E2.4, H5). Staff only; audit-logged. */
export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const body = RaiseAiBudgetRequestSchema.parse(await req.json().catch(() => null));
    const result = await raiseMonthlyCap(getDb(), {
      actorId: principal.userId,
      capInr: body.capInr,
    });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
