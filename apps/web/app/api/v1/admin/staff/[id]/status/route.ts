import { NextResponse } from "next/server";
import { StaffStatusRequestSchema, StaffStatusResponseSchema } from "@gaps/contracts/staff-admin";
import { errorResponse } from "@/server/api";
import { setStaffMemberStatus } from "@/server/admin/staff";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { AuthError } from "@/server/auth/service";
import { log } from "@/server/log";

type Params = { params: Promise<{ id: string }> };

/**
 * POST { status: "disabled" | "active" }: disable or re-enable another staff account (never your
 * own, never the last active staff admin). Disabling signs them out at once. Audit-logged.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const parsed = StaffStatusRequestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AuthError("Invalid request", 400, "INVALID_REQUEST");
    const result = await setStaffMemberStatus(principal, (await params).id, parsed.data);
    log.info("admin.staff.status", {
      targetId: result.member.id,
      status: parsed.data.status,
      sessionsRevoked: result.sessionsRevoked,
    });
    return NextResponse.json(StaffStatusResponseSchema.parse(result), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
