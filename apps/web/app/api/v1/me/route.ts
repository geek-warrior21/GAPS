import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { getStudentLegalStatus } from "@/server/auth/learner";
import { getStudentOnboardingAndAiStatus } from "@/server/auth/welcome";
import { getClassRemovedNotice, getMeClass } from "@/server/classes/membership";
import { getAccountDeletionStatus } from "@/server/account/deletion";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, undefined, { allowDeletionPending: true });
    const schoolEnabled = isSchoolFeaturesEnabled();
    const isStudent = principal.role === "student";
    const [studentMeta, meClass, classNotice, deletion, legal] = isStudent
      ? await Promise.all([
          getStudentOnboardingAndAiStatus(principal.userId),
          schoolEnabled ? getMeClass(principal.userId) : Promise.resolve(null),
          schoolEnabled ? getClassRemovedNotice(principal.userId) : Promise.resolve(null),
          getAccountDeletionStatus(principal.userId),
          getStudentLegalStatus(principal.userId),
        ])
      : [null, null, null, null, null];
    return NextResponse.json({
      schoolFeaturesEnabled: schoolEnabled,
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
              ...(legal ? { legal } : {}),
              ...(meClass ? { class: meClass } : {}),
              ...(classNotice ? { classNotice: { className: classNotice.className } } : {}),
              ...(deletion ? { deletion } : {}),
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
