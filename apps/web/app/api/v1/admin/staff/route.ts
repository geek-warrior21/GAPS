import { NextResponse } from "next/server";
import { StaffListResponseSchema } from "@gaps/contracts/staff-admin";
import { errorResponse } from "@/server/api";
import { listStaff } from "@/server/admin/staff";
import { requireStaffConsole } from "@/server/auth/guard";

export const dynamic = "force-dynamic";

/** GET: staff of the caller's organisation, with their authenticator state (staff_admin only). */
export async function GET(req: Request) {
  try {
    const principal = await requireStaffConsole(req);
    return NextResponse.json(StaffListResponseSchema.parse({ staff: await listStaff(principal) }), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
