import { NextResponse } from "next/server";
import {
  AdminInviteBatchCreateRequestSchema,
  AdminInviteBatchCreateResponseSchema,
} from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { createInviteBatch } from "@/server/admin/invites";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";

/** POST /api/v1/admin/invites/batch: creates N single-use pilot invites (staff only). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const input = AdminInviteBatchCreateRequestSchema.parse(await req.json().catch(() => null));
    const baseUrl =
      process.env.APP_BASE_URL?.trim() || new URL(req.url).origin || "http://localhost:3000";
    const result = await createInviteBatch(principal, input, baseUrl);
    log.info("admin.invite.batch_created", { label: result.label, count: result.count });
    return NextResponse.json(AdminInviteBatchCreateResponseSchema.parse(result), {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
