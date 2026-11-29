import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { getStudentOnboardingAndAiStatus } from "@/server/auth/welcome";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req);
    const studentMeta =
      principal.role === "student" ? await getStudentOnboardingAndAiStatus(principal.userId) : null;
    return NextResponse.json({
      user: {
        id: principal.userId,
        role: principal.role,
        displayName: principal.displayName,
        username: principal.username,
        email: principal.email,
        orgId: principal.orgId,
        cohortId: principal.cohortId,
        cohortName: principal.cohortName,
        ...(studentMeta
          ? {
              cohortGrade: studentMeta.cohortGrade,
              learnerLevel: studentMeta.learnerLevel,
              onboardedAt: studentMeta.onboardedAt,
              isMinor: studentMeta.isMinor,
              ai: studentMeta.ai,
            }
          : {}),
        status: principal.status,
        consents: principal.consents,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
