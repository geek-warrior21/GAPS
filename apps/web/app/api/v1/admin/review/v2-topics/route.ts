import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { z } from "zod";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { listUnreviewedV2Topics, reviewV2Topic } from "@/server/intel/library-batch";

export const dynamic = "force-dynamic";

const ReviewV2TopicRequestSchema = z.object({
  courseId: z.string().min(1).max(120),
  action: z.enum(["approve", "reject"]),
  note: z.string().max(500).optional(),
});

/** GET /api/v1/admin/review/v2-topics: unreviewed v2 topics + 2 random concepts in full (staff only). */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    const topics = await listUnreviewedV2Topics(getDb());
    return NextResponse.json({ topics }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST /api/v1/admin/review/v2-topics: skim-and-approve or reject a v2 topic (staff only). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const input = ReviewV2TopicRequestSchema.parse(await req.json().catch(() => null));
    const result = await reviewV2Topic(getDb(), {
      courseId: input.courseId,
      action: input.action,
      staffId: principal.userId,
      ...(input.note ? { note: input.note } : {}),
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
