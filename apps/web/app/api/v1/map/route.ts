import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { getMyMap } from "@/server/worlds/service";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const map = await getMyMap(principal.userId);
    return NextResponse.json(map);
  } catch (err) {
    return errorResponse(err);
  }
}
