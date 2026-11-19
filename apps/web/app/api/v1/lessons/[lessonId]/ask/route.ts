import { NextResponse } from "next/server";
import { LessonAskRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { askLessonQuestion } from "@/server/lesson/service";

export async function POST(req: Request, { params }: { params: Promise<{ lessonId: string }> }) {
  try {
    const { lessonId } = await params;
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);

    const body: unknown = await req.json().catch(() => null);
    const parsed = LessonAskRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid question payload" } },
        { status: 400 },
      );
    }

    const result = await askLessonQuestion(
      principal.userId,
      lessonId,
      parsed.data.activityId,
      parsed.data.question,
      parsed.data.clientMessageId,
      getDb(),
    );
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
