import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { getWorldBosses } from "@/server/session/engine";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const { id } = await params;
    const bosses = await getWorldBosses(principal.userId, id);
    return NextResponse.json({ worldId: id, bosses });
  } catch (err) {
    return errorResponse(err);
  }
}
