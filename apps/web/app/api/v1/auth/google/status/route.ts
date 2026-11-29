import { NextResponse } from "next/server";
import type { GoogleStatusResponse } from "@gaps/contracts";
import { isGoogleSignInEnabled } from "@/server/auth/google/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload: GoogleStatusResponse = { enabled: isGoogleSignInEnabled() };
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
