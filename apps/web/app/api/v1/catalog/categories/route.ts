import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { getCatalogCategories } from "@/server/worlds/catalog";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    const data = await getCatalogCategories();
    return NextResponse.json(data);
  } catch (err) {
    return errorResponse(err);
  }
}
