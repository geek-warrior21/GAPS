import { NextResponse } from "next/server";
import { UpdateIndividualIntelModeRequestSchema } from "@gaps/contracts";
import { featureFlags, getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

/**
 * Pilot Console: `individual_intel_mode` (off | shadow | on) for learners without a class
 * (INTELLIGENCE §A20.4, §A16). Staff only.
 */
export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requireStaffConsole(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = UpdateIndividualIntelModeRequestSchema.parse(body);
    const value = { mode: parsed.mode };
    await getDb()
      .insert(featureFlags)
      .values({ key: "individual_intel_mode", value, updatedBy: principal.userId })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value, updatedBy: principal.userId, updatedAt: new Date() },
      });
    return NextResponse.json({ individualIntelMode: parsed.mode });
  } catch (err) {
    return errorResponse(err);
  }
}
