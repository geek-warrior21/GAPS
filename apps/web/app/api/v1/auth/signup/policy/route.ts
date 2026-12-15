import { NextResponse } from "next/server";
import type { SignupPolicyResponse } from "@gaps/contracts";
import { getLearnerAgePolicy } from "@/server/auth/age-policy";
import { readPilotMinAge, readSignupMode } from "@/server/auth/signup-pass";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload: SignupPolicyResponse = {
    policy: getLearnerAgePolicy(),
    signupMode: readSignupMode(),
    schoolFeaturesEnabled: isSchoolFeaturesEnabled(),
    pilotMinAge: readPilotMinAge(),
  };
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
