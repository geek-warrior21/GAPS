import { NextResponse } from "next/server";
import { AdminErrorGroupsResponseSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { listErrorGroups } from "@/server/admin/errors";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireStaffConsole(req);
    const url = new URL(req.url);
    const statusParam = url.searchParams.get("status");
    const sourceParam = url.searchParams.get("source");
    const sinceParam = url.searchParams.get("sinceVersion");

    const status =
      statusParam === "open" ||
      statusParam === "resolved" ||
      statusParam === "ignored" ||
      statusParam === "all"
        ? statusParam
        : "open";
    const source = sourceParam === "server" || sourceParam === "client" ? sourceParam : "all";
    const sinceVersion = sinceParam && sinceParam.length > 0 ? sinceParam : undefined;

    const payload = await listErrorGroups({ status, source, sinceVersion });
    return NextResponse.json(AdminErrorGroupsResponseSchema.parse(payload), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err, { route: "/api/v1/admin/errors", method: "GET", role: "staff" });
  }
}
