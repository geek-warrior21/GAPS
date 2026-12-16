import { NextResponse } from "next/server";
import {
  isPilotParentAckEnabled,
  readLegalVersions,
  type SignupPolicyResponse,
} from "@gaps/contracts";
import { getLearnerAgePolicy } from "@/server/auth/age-policy";
import { readPilotMinAge, readSignupMode } from "@/server/auth/signup-pass";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";

export const dynamic = "force-dynamic";

export async function GET() {
  const { privacyVersion, termsVersion } = readLegalVersions();
  const minAge = readPilotMinAge();
  const payload: SignupPolicyResponse = {
    policy: getLearnerAgePolicy(),
    signupMode: readSignupMode(),
    privacyVersion,
    termsVersion,
    pilotParentAck: isPilotParentAckEnabled(),
    privacyContactEmail: process.env.PRIVACY_CONTACT_EMAIL?.trim() || null,
  };
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Gaps-School-Features": isSchoolFeaturesEnabled() ? "1" : "0",
  };
  if (minAge !== null) {
    headers["X-Gaps-Pilot-Min-Age"] = String(minAge);
  }
  return NextResponse.json(payload, { headers });
}
