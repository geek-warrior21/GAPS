import { NextResponse } from "next/server";
import { AdminFeedbackFilterSchema, AdminFeedbackListResponseSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { formatFeedbackCsv, listAdminFeedback } from "@/server/feedback";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/feedback: staff-only newest-first feedback list with rating/date filters and CSV export. */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    const url = new URL(req.url);
    const ratingParam = url.searchParams.get("rating");
    const fromParam = url.searchParams.get("from");
    const toParam = url.searchParams.get("to");
    const format = url.searchParams.get("format");

    const filter = AdminFeedbackFilterSchema.parse({
      rating: ratingParam ? Number(ratingParam) : undefined,
      from: fromParam && fromParam.length > 0 ? fromParam : undefined,
      to: toParam && toParam.length > 0 ? toParam : undefined,
    });

    const items = await listAdminFeedback(filter);

    if (format === "csv") {
      return new NextResponse(formatFeedbackCsv(items), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="pilot-feedback.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json(AdminFeedbackListResponseSchema.parse({ items }), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
