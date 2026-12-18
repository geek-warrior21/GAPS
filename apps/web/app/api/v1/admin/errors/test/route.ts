import { NextResponse } from "next/server";
import { AdminTestErrorResponseSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { recordError } from "@/server/errors/recorder";

export const dynamic = "force-dynamic";

/** POST /api/v1/admin/errors/test: records a synthetic server test error for Console verification. */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    assertSameOrigin(req);
    await requireStaffConsole(req);
    const testErr = new Error("Synthetic server test error triggered from Console");
    testErr.name = "ConsoleTestServerError";
    const result = await recordError({
      source: "server",
      error: testErr,
      route: "/api/v1/admin/errors/test",
      method: "POST",
      statusCode: 500,
      role: "staff",
      userAgent: req.headers.get("user-agent"),
    });
    return NextResponse.json(
      AdminTestErrorResponseSchema.parse({ ok: true, groupId: result.groupId ?? null }),
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err, {
      route: "/api/v1/admin/errors/test",
      method: "POST",
      role: "staff",
    });
  }
}
