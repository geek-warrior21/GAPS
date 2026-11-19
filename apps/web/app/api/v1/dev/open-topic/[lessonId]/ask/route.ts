import { NextResponse } from "next/server";
import { LessonAskRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireDevTools } from "@/server/dev-tools";
import { askPreviewLesson } from "@/server/open-topic/dev-preview";
import { isOpenLessonId } from "@/server/open-topic/session";

export async function POST(req: Request, { params }: { params: Promise<{ lessonId: string }> }) {
  try {
    await requireDevTools(req);
    const { lessonId } = await params;
    const body: unknown = await req.json().catch(() => null);
    const parsed = LessonAskRequestSchema.safeParse(body);
    if (!isOpenLessonId(lessonId) || !parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid question payload" } },
        { status: 400 },
      );
    }
    return NextResponse.json(
      await askPreviewLesson(
        lessonId,
        parsed.data.activityId,
        parsed.data.question,
        parsed.data.clientMessageId,
        getDb(),
      ),
    );
  } catch (err) {
    return errorResponse(err);
  }
}
