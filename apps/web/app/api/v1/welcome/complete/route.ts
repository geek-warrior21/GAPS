import { NextResponse } from "next/server";
import { WelcomeCompleteRequestSchema } from "@gaps/contracts";
import { createStudentRepo, getDb, getStudentWorld } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { markStudentOnboardedForLesson } from "@/server/auth/welcome";
import { whenCourseGenerationSettled } from "@/server/worlds/service";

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

    if (parsed.action === "world") {
      const world = await getStudentWorld(db, principal.userId, parsed.worldId);
      if (!world) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "World not found." } },
          { status: 404 },
        );
      }
      await repo.ensureStudentState();
      await repo.updateStudentState({ onboardedAt: new Date() });
      let latestWorld = world;
      if (latestWorld.course.status === "preparing") {
        await Promise.race([
          whenCourseGenerationSettled(latestWorld.course.id),
          new Promise<void>((resolve) => setTimeout(resolve, 10_000)),
        ]);
        latestWorld = (await getStudentWorld(db, principal.userId, parsed.worldId)) ?? world;
      }
      const redirectTo =
        latestWorld.course.status === "ready"
          ? `/session?worldId=${encodeURIComponent(latestWorld.world.id)}&mode=learn`
          : `/worlds/${encodeURIComponent(latestWorld.world.id)}`;
      return NextResponse.json({
        ok: true,
        worldId: latestWorld.world.id,
        redirectTo,
      });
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

    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Create a world via POST /api/v1/worlds and finish with action: 'world'.",
        },
      },
      { status: 400 },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
