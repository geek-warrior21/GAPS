import { NextResponse } from "next/server";
import { ReasoningEvaluationRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { evaluateStudentReasoning } from "@/server/dynamic-curriculum";

export async function POST(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student", "teacher", "staff_admin"]);
    if (principal.role === "student") {
      requireCoreConsent(principal);
    }

    const body = await req.json().catch(() => null);
    const parsed = ReasoningEvaluationRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid reasoning evaluation request parameters.",
          },
        },
        { status: 400 },
      );
    }

    const result = await evaluateStudentReasoning(parsed.data, {
      studentId: principal.role === "student" ? principal.userId : undefined,
      db: getDb(),
    });
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
