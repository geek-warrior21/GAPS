import { NextResponse } from "next/server";
import { CatalogSearchResponseSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { searchCatalog } from "@/server/explore/search";
import { getLearnerTopicTier, isCatalogSearchOnlyLearner } from "@/server/explore/tier";

/**
 * E3.3 (A3): in-Gaps catalog search (Postgres full text + trigram) over ready catalog courses at
 * the learner's tier. No model call; the query is never stored or logged.
 */
export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const db = getDb();
    const q = new URL(req.url).searchParams.get("q") ?? "";
    const tier = await getLearnerTopicTier(principal.userId, db);
    const hits = await searchCatalog(db, {
      query: q,
      tier,
      limit: 10,
      reviewedOnly: await isCatalogSearchOnlyLearner(principal.userId, db),
    });
    return NextResponse.json(
      CatalogSearchResponseSchema.parse({
        results: hits.map((h) => ({
          courseId: h.courseId,
          title: h.title,
          description: h.description,
          icon: h.icon,
        })),
      }),
    );
  } catch (err) {
    return errorResponse(err);
  }
}
