import { NextResponse } from "next/server";
import { PatchWorldRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { getWorldDetail, patchWorld } from "@/server/worlds/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const { id } = await params;
    const detail = await getWorldDetail(principal.userId, id);
    return NextResponse.json(detail);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const { id } = await params;
    const body: unknown = await req.json().catch(() => null);
    const parsed = PatchWorldRequestSchema.parse(body);
    const world = await patchWorld(principal.userId, id, parsed);
    return NextResponse.json({ world });
  } catch (err) {
    return errorResponse(err);
  }
}
