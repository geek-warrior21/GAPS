import { NextResponse } from "next/server";
import { DynamicItemGenerateRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { generateDynamicItem, toClientItemView } from "@/server/dynamic-curriculum";

export async function POST(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    if (principal.role === "student") {
      requireCoreConsent(principal);
    }

    const body = await req.json().catch(() => null);
    const parsed = DynamicItemGenerateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid dynamic item generation request parameters.",
          },
        },
        { status: 400 },
      );
    }

    const itemSpec = await generateDynamicItem(parsed.data, {
      studentId: principal.role === "student" ? principal.userId : undefined,
      db: getDb(),
    });

    // If caller is student, return client view with answer keys redacted (Invariant #8)
    if (principal.role === "student") {
      return NextResponse.json(toClientItemView(itemSpec));
    }

    return NextResponse.json(itemSpec);
  } catch (err) {
    return errorResponse(err);
  }
}
