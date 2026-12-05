import { NextResponse } from "next/server";
import { SetRestrictedAlternativeRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import {
  listRestrictedAlternatives,
  setRestrictedAlternative,
} from "@/server/admin/restricted-alternatives";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

/** Pilot Console: staff-written alternatives for restricted topics (E3.2, B2). Staff only. */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    return NextResponse.json(await listRestrictedAlternatives(getDb()));
  } catch (err) {
    return errorResponse(err);
  }
}

/** Set or clear (courseId null) the alternative for one restricted topic; audit-logged. */
export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const body = SetRestrictedAlternativeRequestSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(
      await setRestrictedAlternative(getDb(), { ...body, actorId: principal.userId }),
    );
  } catch (err) {
    return errorResponse(err);
  }
}
