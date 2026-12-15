import { NextResponse } from "next/server";
import { RecordConsentRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { assertCanAccessStudent, requirePrincipal } from "@/server/auth/guard";
import { consentRecords, eq, getDb, users } from "@gaps/db";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

export async function POST(req: Request, { params }: { params: Promise<{ studentId: string }> }) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    const { studentId } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const db = getDb();

    const student = await assertCanAccessStudent(principal, studentId, db);

    const body: unknown = await req.json();
    const parsed = RecordConsentRequestSchema.parse(body);

    const consentId = `con_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const [record] = await db
      .insert(consentRecords)
      .values({
        id: consentId,
        studentId,
        scope: parsed.scope,
        method: parsed.method,
        evidenceRef: parsed.evidenceRef,
        recordedBy: principal.userId,
        grantedAt: new Date(),
      })
      .returning();

    // If core_learning consent granted, promote student status from pending_consent to active
    if (parsed.scope === "core_learning" && student.status === "pending_consent") {
      await db.update(users).set({ status: "active" }).where(eq(users.id, studentId));
    }

    return NextResponse.json({ consent: record }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
