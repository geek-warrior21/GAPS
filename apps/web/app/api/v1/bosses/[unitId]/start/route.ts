import { NextResponse } from "next/server";
import { StartUnitBossRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { startUnitBossBattle } from "@/server/session/engine";

export async function POST(req: Request, { params }: { params: Promise<{ unitId: string }> }) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const { unitId } = await params;
    const body: unknown = await req.json().catch(() => null);
    const parsed = StartUnitBossRequestSchema.parse(body);
    const session = await startUnitBossBattle(principal.userId, unitId, parsed.worldId);
    return NextResponse.json(session, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
