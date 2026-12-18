import { NextResponse } from "next/server";
import {
  AdminErrorGroupDetailResponseSchema,
  AdminErrorStatusUpdateSchema,
  ErrorGroupSummarySchema,
} from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { getErrorGroupDetail, updateErrorGroupStatus } from "@/server/admin/errors";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    await requireStaffConsole(req);
    const { id } = await context.params;
    const detail = await getErrorGroupDetail(id);
    if (!detail) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Error group not found" } },
        { status: 404 },
      );
    }
    return NextResponse.json(AdminErrorGroupDetailResponseSchema.parse(detail), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err, { route: "/api/v1/admin/errors/:id", method: "GET", role: "staff" });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(req);
    await requireStaffConsole(req);
    const { id } = await context.params;
    const input = AdminErrorStatusUpdateSchema.parse(await req.json().catch(() => null));
    const updated = await updateErrorGroupStatus(id, input.status);
    if (!updated) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Error group not found" } },
        { status: 404 },
      );
    }
    return NextResponse.json(ErrorGroupSummarySchema.parse(updated), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err, {
      route: "/api/v1/admin/errors/:id",
      method: "PATCH",
      role: "staff",
    });
  }
}
