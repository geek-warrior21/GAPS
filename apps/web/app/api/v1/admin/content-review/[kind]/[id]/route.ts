import { NextResponse } from "next/server";
import { z } from "zod";
import {
  CURATED_CONTENT_KINDS,
  ContentReviewDecisionRequestSchema,
  ContentReviewDetailSchema,
} from "@gaps/contracts/content-review";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { decideReview, getReviewDetail } from "@/server/content-review/service";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ kind: string; id: string }> };
const KindSchema = z.enum(CURATED_CONTENT_KINDS);

/** GET: one entry as a learner sees it (samples with key and verifier result). Staff only. */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireStaffConsole(req);
    const { kind, id } = await params;
    const detail = await getReviewDetail(KindSchema.parse(kind), decodeURIComponent(id));
    return NextResponse.json(ContentReviewDetailSchema.parse(detail), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST { decision: approve | needs_changes, contentHash, note? }: a review decision. */
export async function POST(req: Request, { params }: Params) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const { kind, id } = await params;
    const input = ContentReviewDecisionRequestSchema.parse(await req.json().catch(() => null));
    const detail = await decideReview(
      principal,
      KindSchema.parse(kind),
      decodeURIComponent(id),
      input,
    );
    log.info("admin.content_review.decided", {
      kind,
      contentId: detail.entry.id,
      decision: input.decision,
    });
    return NextResponse.json(ContentReviewDetailSchema.parse(detail), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
