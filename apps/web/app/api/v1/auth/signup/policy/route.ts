import { NextResponse } from "next/server";
import type { SignupPolicyResponse } from "@gaps/contracts";
import { getLearnerAgePolicy } from "@/server/auth/age-policy";
import { readSignupMode } from "@/server/auth/signup-pass";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload: SignupPolicyResponse = {
    policy: getLearnerAgePolicy(),
    signupMode: readSignupMode(),
  };
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
