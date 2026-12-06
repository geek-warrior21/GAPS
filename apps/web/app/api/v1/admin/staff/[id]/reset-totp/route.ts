import { NextResponse } from "next/server";
import { StaffTotpResetResponseSchema } from "@gaps/contracts/staff-admin";
import { errorResponse } from "@/server/api";
import { resetStaffMemberTotp } from "@/server/admin/staff";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { log } from "@/server/log";

type Params = { params: Promise<{ id: string }> };

/** POST: reset another staff admin's authenticator (never your own). Audit-logged. */
export async function POST(req: Request, { params }: Params) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const result = await resetStaffMemberTotp(principal, (await params).id);
    log.info("admin.staff.totp_reset", {
      targetId: result.member.id,
      sessionsRevoked: result.sessionsRevoked,
    });
    return NextResponse.json(StaffTotpResetResponseSchema.parse(result), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
