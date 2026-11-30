import { NextResponse } from "next/server";
import { ExploreCatalogGenerateRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { createStaffCatalogCourses } from "@/server/intel/author";

export async function POST(req: Request) {
  try {
    await requirePrincipal(req, ["staff_admin"]);

    const body: unknown = await req.json();
    const parsed = ExploreCatalogGenerateRequestSchema.parse(body);

    const result = await createStaffCatalogCourses(getDb(), {
      titles: parsed.titles,
      gradeBand: parsed.gradeBand,
    });

    return NextResponse.json(result, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}
