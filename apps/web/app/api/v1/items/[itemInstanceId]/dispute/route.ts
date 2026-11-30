import { NextResponse } from "next/server";
import { DisputeItemRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { submitItemDispute } from "@/server/intel/disputes";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ itemInstanceId: string }> },
) {
  try {
    const { itemInstanceId } = await params;
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);

    const body: unknown = await req.json();
    const parsed = DisputeItemRequestSchema.parse(body);

    await submitItemDispute(getDb(), {
      studentId: principal.userId,
      itemInstanceId,
      reason: parsed.reason,
    });

    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
