import { NextResponse } from "next/server";
import { DisputeItemRequestSchema } from "@gaps/contracts";
import { and, eq, getDb, packItems } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { ClassApprovalError, reportItemAsStaff } from "@/server/intel/class-approval";

/** E1.4: a staff report on one item of a pack (Pilot Console). */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> },
) {
  try {
    assertSameOrigin(req);
    const { id, itemId } = await params;
    const principal = await requireStaffConsole(req);
    const body = DisputeItemRequestSchema.parse(await req.json().catch(() => ({})));
    const db = getDb();
    const [item] = await db
      .select({ id: packItems.id })
      .from(packItems)
      .where(and(eq(packItems.id, itemId), eq(packItems.packId, id)))
      .limit(1);
    if (!item) throw new ClassApprovalError("Pack item not found", 404, "PACK_ITEM_NOT_FOUND");
    const result = await reportItemAsStaff(principal, item.id, body.reason, db);
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
