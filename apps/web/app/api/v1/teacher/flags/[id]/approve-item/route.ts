import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { approveItemForClass } from "@/server/intel/class-approval";

/** E1.4: a class teacher's "Approve for my class" on an AI-made item in the class review queue. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const result = await approveItemForClass(principal, id, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
