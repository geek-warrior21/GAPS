import { NextResponse } from "next/server";
import { AdminCatalogTopicReviewSchema } from "@gaps/contracts";
import { ContentReviewDecisionRequestSchema } from "@gaps/contracts/content-review";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { catalogTopicReview, decideCatalogTopicReview } from "@/server/catalog/console";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/** GET: a built catalog topic as staff read it for under-13 review. Staff only. */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireStaffConsole(req);
    const { slug } = await params;
    const review = await catalogTopicReview(decodeURIComponent(slug));
    return NextResponse.json(AdminCatalogTopicReviewSchema.parse(review), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST { decision: approve | needs_changes, contentHash, note? }: the under-13 review. */
export async function POST(req: Request, { params }: Params) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const { slug } = await params;
    const input = ContentReviewDecisionRequestSchema.parse(await req.json().catch(() => null));
    const review = await decideCatalogTopicReview(principal, decodeURIComponent(slug), input);
    log.info("admin.catalog_review.decided", { slug: review.slug, decision: input.decision });
    return NextResponse.json(AdminCatalogTopicReviewSchema.parse(review));
  } catch (err) {
    return errorResponse(err);
  }
}
