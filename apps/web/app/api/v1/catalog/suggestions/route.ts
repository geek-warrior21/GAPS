import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { getCatalogSuggestions } from "@/server/worlds/catalog";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const url = new URL(req.url);
    const level = url.searchParams.get("level")?.trim() || undefined;
    const data = await getCatalogSuggestions(principal.userId, level);
    return NextResponse.json({
      ...data,
      openTopicEntryEnabled:
        process.env.NODE_ENV !== "production" && process.env.OPEN_TOPIC_STUDENT_ENTRY === "true",
    });
  } catch (err) {
    return errorResponse(err);
  }
}
