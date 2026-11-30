import { NextResponse } from "next/server";
import { CreateWorldRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { createWorldForStudent, listMyWorlds } from "@/server/worlds/service";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const url = new URL(req.url);
    const includeArchivedRaw = url.searchParams.get("includeArchived");
    const includeArchived = includeArchivedRaw === "1" || includeArchivedRaw === "true";
    const data = await listMyWorlds(principal.userId, undefined, { includeArchived });
    return NextResponse.json(data);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const body: unknown = await req.json().catch(() => null);
    const parsed = CreateWorldRequestSchema.parse(body);
    const result = await createWorldForStudent(principal.userId, parsed);
    return NextResponse.json(result, {
      status: !result.gated && result.created ? 201 : 200,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
