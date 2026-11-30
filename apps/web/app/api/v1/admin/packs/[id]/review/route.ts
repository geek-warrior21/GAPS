import { NextResponse } from "next/server";
import { ReviewPackRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { reviewContentPack } from "@/server/intel/promotion";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const principal = await requirePrincipal(req, ["staff_admin"]);

    const body: unknown = await req.json();
    const parsed = ReviewPackRequestSchema.parse(body);

    const result = await reviewContentPack(getDb(), {
      packId: id,
      action: parsed.action,
      itemIds: parsed.itemIds,
      note: parsed.note,
      reviewerId: principal.userId,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return errorResponse(err);
  }
}
