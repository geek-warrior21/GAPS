import { NextResponse } from "next/server";
import { UpdateCohortIntelSettingsRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { getCohortIntelSettings, updateCohortIntelSettings } from "@/server/admin/console-service";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const principal = await requireStaffConsole(req);
    const cohort = await getCohortIntelSettings(principal, id, getDb());
    return NextResponse.json({ cohort });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await params;
    const principal = await requireStaffConsole(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = UpdateCohortIntelSettingsRequestSchema.parse(body);
    const cohort = await updateCohortIntelSettings(principal, id, parsed, getDb());
    return NextResponse.json({ cohort });
  } catch (err) {
    return errorResponse(err);
  }
}
