import { NextResponse } from "next/server";
import { AdminInviteSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { revokeInvite } from "@/server/admin/invites";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { log } from "@/server/log";

type Params = { params: Promise<{ id: string }> };

/** POST: revoke an invite; codes already used keep their accounts. Idempotent. */
export async function POST(req: Request, { params }: Params) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const invite = await revokeInvite(principal, (await params).id);
    log.info("admin.invite.revoked", { inviteId: invite.id });
    return NextResponse.json(AdminInviteSchema.parse(invite));
  } catch (err) {
    return errorResponse(err);
  }
}
