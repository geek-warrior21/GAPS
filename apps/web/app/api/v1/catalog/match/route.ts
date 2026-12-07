import { NextResponse } from "next/server";
import { CatalogMatchResponseSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { catalogOffersFor } from "@/server/catalog/offers";

/**
 * Session 15: "Ready now" for a typed topic: close catalog topics (and other learners' ready
 * topics) before anything is generated. No model call; the query is never stored or logged.
 */
export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 160);
    const matches = await catalogOffersFor(getDb(), principal.userId, q);
    return NextResponse.json(CatalogMatchResponseSchema.parse({ matches }));
  } catch (err) {
    return errorResponse(err);
  }
}
