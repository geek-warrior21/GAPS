import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import {
  getFirstRunSuggestionsPayload,
  getStudentOnboardingAndAiStatus,
} from "@/server/auth/welcome";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const status = await getStudentOnboardingAndAiStatus(principal.userId);
    return NextResponse.json({
      student: {
        id: principal.userId,
        displayName: principal.displayName,
        cohortId: principal.cohortId,
        cohortName: principal.cohortName ?? null,
        ...status,
      },
      suggestions: getFirstRunSuggestionsPayload(),
    });
  } catch (err) {
    return errorResponse(err);
  }
}
