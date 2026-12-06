import { NextResponse } from "next/server";
import { ContentReviewQueueSchema } from "@gaps/contracts/content-review";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { listReviewQueue } from "@/server/content-review/service";

export const dynamic = "force-dynamic";

/** GET: curated lessons, templates and bank items by course and concept, with review state. */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    return NextResponse.json(ContentReviewQueueSchema.parse(await listReviewQueue()), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
