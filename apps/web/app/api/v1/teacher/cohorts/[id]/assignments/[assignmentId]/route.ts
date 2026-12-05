import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { unassignWorldFromClass } from "@/server/classes/assignments";

type Params = { params: Promise<{ id: string; assignmentId: string }> };

/** E5: unassign a world; every learner keeps it as their own. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const { id, assignmentId } = await params;
    await unassignWorldFromClass(principal, id, assignmentId);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
