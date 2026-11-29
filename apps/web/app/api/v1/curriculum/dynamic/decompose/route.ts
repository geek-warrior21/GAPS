import { NextResponse } from "next/server";
import { TopicDecompositionRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { decomposeTopic } from "@/server/dynamic-curriculum";

export async function POST(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    if (principal.role === "student") {
      requireCoreConsent(principal);
    }

    const body = await req.json().catch(() => null);
    const parsed = TopicDecompositionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Provide a valid topic (2 to 120 chars) and level (6 to 8).",
          },
        },
        { status: 400 },
      );
    }

    const result = await decomposeTopic(parsed.data, {
      studentId: principal.role === "student" ? principal.userId : undefined,
      db: getDb(),
    });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
