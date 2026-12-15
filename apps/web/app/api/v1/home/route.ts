import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";
import { getWorldsHome } from "@/server/session/engine";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    const dashboard = await getWorldsHome(principal.userId);
    const schoolFeaturesEnabled = isSchoolFeaturesEnabled();
    return NextResponse.json({
      ...dashboard,
      ...(schoolFeaturesEnabled ? {} : { classRemovedNotice: null }),
      schoolFeaturesEnabled,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
