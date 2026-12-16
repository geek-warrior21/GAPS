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
  const payload: SignupPolicyResponse = {
    policy: getLearnerAgePolicy(),
    signupMode: readSignupMode(),
    privacyVersion,
    termsVersion,
    pilotParentAck: isPilotParentAckEnabled(),
  };
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "no-store",
      "X-Gaps-School-Features": isSchoolFeaturesEnabled() ? "1" : "0",
      "X-Gaps-Pilot-Min-Age": String(readPilotMinAge()),
    },
  });
}
