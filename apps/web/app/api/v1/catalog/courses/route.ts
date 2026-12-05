import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { getDb } from "@gaps/db";
import { getLearnerTopicTier } from "@/server/explore/tier";
import { getCatalogCourses } from "@/server/worlds/catalog";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    const url = new URL(req.url);
    const categoryId = url.searchParams.get("categoryId")?.trim() || undefined;
    const q = url.searchParams.get("q")?.trim() || undefined;
    const level = url.searchParams.get("level")?.trim() || undefined;
    // B1: learners see their own tier; teachers see what their (under-18) classes may see.
    const viewerTier =
      principal.role === "staff_admin"
        ? "adult"
        : principal.role === "student"
          ? await getLearnerTopicTier(principal.userId, getDb())
          : "under_18";
    const data = await getCatalogCourses({ categoryId, q, level, viewerTier });
    return NextResponse.json(data);
  } catch (err) {
    return errorResponse(err);
  }
}
