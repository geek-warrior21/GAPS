import { NextResponse } from "next/server";
import type { SignupPolicyResponse } from "@gaps/contracts";
import { getLearnerAgePolicy } from "@/server/auth/age-policy";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload: SignupPolicyResponse = { policy: getLearnerAgePolicy() };
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
