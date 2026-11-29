import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { getCatalogCourses } from "@/server/worlds/catalog";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    const url = new URL(req.url);
    const categoryId = url.searchParams.get("categoryId")?.trim() || undefined;
    const q = url.searchParams.get("q")?.trim() || undefined;
    const level = url.searchParams.get("level")?.trim() || undefined;
    const data = await getCatalogCourses({ categoryId, q, level });
    return NextResponse.json(data);
  } catch (err) {
    return errorResponse(err);
  }
}
