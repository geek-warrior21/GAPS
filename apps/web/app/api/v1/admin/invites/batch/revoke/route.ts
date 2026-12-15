import { NextResponse } from "next/server";
import {
  AdminInviteBatchRevokeRequestSchema,
  AdminInviteBatchRevokeResponseSchema,
} from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { revokeInviteBatch } from "@/server/admin/invites";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";

/** POST /api/v1/admin/invites/batch/revoke: revokes all active invites in a batch (staff only). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const { label } = AdminInviteBatchRevokeRequestSchema.parse(await req.json().catch(() => null));
    const result = await revokeInviteBatch(principal, label);
    log.info("admin.invite.batch_revoked", {
      label: result.label,
      revokedCount: result.revokedCount,
    });
    return NextResponse.json(AdminInviteBatchRevokeResponseSchema.parse(result), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
