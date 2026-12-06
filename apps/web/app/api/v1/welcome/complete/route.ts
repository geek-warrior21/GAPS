import { SERVER_ERRORS } from "@/server/server-errors";
import { NextResponse } from "next/server";
import { WelcomeCompleteRequestSchema } from "@gaps/contracts";
import { createStudentRepo, getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { resolveWelcomeWorldRedirect } from "@/server/auth/welcome";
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
      const outcome = await resolveWelcomeWorldRedirect(
        principal.userId,
        parsed.worldId,
        whenCourseGenerationSettled,
        db,
      );
      if (!outcome) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: SERVER_ERRORS.worldNotFound } },
          { status: 404 },
        );
      }
      return NextResponse.json({
        ok: true,
        worldId: outcome.worldId,
        redirectTo: outcome.redirectTo,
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
