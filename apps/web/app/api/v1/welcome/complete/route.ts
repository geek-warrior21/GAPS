import { NextResponse } from "next/server";
import { WelcomeCompleteRequestSchema } from "@gaps/contracts";
import { getFirstRunSuggestionById, getTopicById } from "@gaps/content";
import { createStudentRepo, getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { markStudentOnboardedForLesson } from "@/server/auth/welcome";
import { getPrimaryLessonIdForTopic, isLessonAvailable } from "@/server/lesson/service";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const body: unknown = await req.json().catch(() => null);
    const parsed = WelcomeCompleteRequestSchema.parse(body);
    const db = getDb();
    const repo = createStudentRepo(principal.userId, db);

    if (parsed.action === "skip") {
      await repo.ensureStudentState();
      await repo.updateStudentState({ onboardedAt: new Date() });
      return NextResponse.json({ ok: true, redirectTo: "/home" });
    }

    if (parsed.action === "open_lesson") {
      const marked = await markStudentOnboardedForLesson(principal.userId, parsed.lessonId, db);
      if (!marked) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Lesson not found." } },
          { status: 404 },
        );
      }
      return NextResponse.json({
        ok: true,
        lessonId: parsed.lessonId,
        redirectTo: `/lesson/${parsed.lessonId}`,
      });
    }

    const suggestion = getFirstRunSuggestionById(parsed.suggestionId);
    const topic = suggestion ? getTopicById(suggestion.topicId) : undefined;
    if (!suggestion || !topic) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Unknown suggestion selected." } },
        { status: 400 },
      );
    }

    const lessonId = getPrimaryLessonIdForTopic(topic);
    if (!isLessonAvailable(lessonId)) {
      return NextResponse.json({
        ok: false,
        reason: "lesson_unavailable",
        message: "This lesson isn't available yet. Try another suggestion or skip to Home.",
      });
    }

    await repo.ensureStudentState();
    await repo.updateStudentState({ onboardedAt: new Date() });
    return NextResponse.json({
      ok: true,
      lessonId,
      redirectTo: `/lesson/${lessonId}`,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
