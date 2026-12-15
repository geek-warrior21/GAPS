import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { getLearnerAudience } from "@/server/learn/audience";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { getStudentOnboardingAndAiStatus } from "@/server/auth/welcome";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";
import { getCatalogSuggestions } from "@/server/worlds/catalog";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const [status, suggestionsPayload] = await Promise.all([
      getStudentOnboardingAndAiStatus(principal.userId),
      getCatalogSuggestions(principal.userId),
    ]);
    return NextResponse.json({
      student: {
        id: principal.userId,
        displayName: principal.displayName,
        cohortId: principal.cohortId,
        cohortName: principal.cohortName ?? null,
        audience: await getLearnerAudience(principal.userId, getDb()),
        ...status,
      },
      suggestions: suggestionsPayload.suggestions,
      level: suggestionsPayload.level,
      aiAllowed: suggestionsPayload.aiAllowed,
      schoolFeaturesEnabled: isSchoolFeaturesEnabled(),
    });
  } catch (err) {
    return errorResponse(err);
  }
}
