import { NextResponse } from "next/server";
import { WelcomeLevelRequestSchema } from "@gaps/contracts";
import { createStudentRepo, getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const body: unknown = await req.json().catch(() => null);
    const parsed = WelcomeLevelRequestSchema.parse(body);

    const repo = createStudentRepo(principal.userId, getDb());
    await repo.ensureStudentState();
    await repo.updateStudentState({ learnerLevel: parsed.learnerLevel });

    return NextResponse.json({ learnerLevel: parsed.learnerLevel });
  } catch (err) {
    return errorResponse(err);
  }
}
