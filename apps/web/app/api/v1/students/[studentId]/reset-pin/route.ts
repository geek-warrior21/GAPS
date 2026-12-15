import { NextResponse } from "next/server";
import { ResetPinRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { assertCanAccessStudent, requirePrincipal } from "@/server/auth/guard";
import { eq, getDb, hashPin, users } from "@gaps/db";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

export async function POST(req: Request, { params }: { params: Promise<{ studentId: string }> }) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    const { studentId } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const db = getDb();

    const student = await assertCanAccessStudent(principal, studentId, db);

    const body: unknown = await req.json();
    const parsed = ResetPinRequestSchema.parse(body);

    const pinHash = hashPin(parsed.newPin);
    const restoredStatus = student.status === "locked" ? "active" : student.status;

    await db
      .update(users)
      .set({
        pinHash,
        failedLogins: 0,
        lockedUntil: null,
        status: restoredStatus,
      })
      .where(eq(users.id, studentId));

    return NextResponse.json({ success: true });
  } catch (err) {
    return errorResponse(err);
  }
}
