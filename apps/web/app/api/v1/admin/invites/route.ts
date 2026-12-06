import { NextResponse } from "next/server";
import {
  AdminInviteCreateRequestSchema,
  AdminInviteCreateResponseSchema,
  AdminInviteListResponseSchema,
} from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { createInvite, listInvites } from "@/server/admin/invites";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/invites: sign-up invites and the sign-up mode (staff only). */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    return NextResponse.json(AdminInviteListResponseSchema.parse(await listInvites()), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST { label, maxUses, expiresInDays }: a new invite. The code is in this response only. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const input = AdminInviteCreateRequestSchema.parse(await req.json().catch(() => null));
    const result = await createInvite(principal, input);
    log.info("admin.invite.created", { inviteId: result.invite.id, maxUses: input.maxUses });
    return NextResponse.json(AdminInviteCreateResponseSchema.parse(result), {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
