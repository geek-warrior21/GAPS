import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { getWorldMap } from "@/server/worlds/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const { id } = await params;
    const map = await getWorldMap(principal.userId, id);
    return NextResponse.json(map);
  } catch (err) {
    return errorResponse(err);
  }
}
