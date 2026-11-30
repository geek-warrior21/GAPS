import { NextResponse } from "next/server";
import { getDefaultLessonForTopic, LESSON_REGISTRY } from "@gaps/content";
import { LessonPlanGenerateRequestSchema, type LessonPlan } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireDevTools } from "@/server/dev-tools";
import { validateLessonPlan } from "@/server/lesson/planner-validator";

function selectPreviewLesson(subject: string, topicId: string, profileType?: string): LessonPlan {
  const candidates = Object.values(LESSON_REGISTRY).filter(
    (l) => l.topicId === topicId || l.subject === subject,
  );
  if (profileType === "ready_for_challenge") {
    const challengeMatch = candidates.find(
      (l) =>
        l.topicId === topicId &&
        l.activities.filter((a) => a.type === "independent_check").length >= 2,
    );
    if (challengeMatch) return challengeMatch;
  }
  const byTopic = getDefaultLessonForTopic(topicId);
  if (byTopic) return byTopic;
  return candidates[0] ?? Object.values(LESSON_REGISTRY)[0]!;
}

export async function POST(req: Request) {
  try {
    await requireDevTools(req);
    const body = await req.json();
    const parsed = LessonPlanGenerateRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              "Invalid lesson plan generation request: " +
              parsed.error.issues.map((i) => i.message).join(", "),
          },
        },
        { status: 400 },
      );
    }

    const { subject, topicId, objectiveId, learnerProfile } = parsed.data;
    const t0 = performance.now();
    const plan = selectPreviewLesson(subject, topicId, learnerProfile?.profileType);
    const validation = validateLessonPlan(plan, objectiveId ?? plan.topicId, learnerProfile);
    const latencyMs = Math.round(performance.now() - t0);

    return NextResponse.json({
      plan: validation.validatedPlan ?? plan,
      isFallback: true,
      fallbackReason: "AUTHORED_CURRICULUM_BASELINE",
      metadata: {
        model: "authored-curriculum-v1",
        version: "1.0",
        latencyMs,
        validation: validation.outcome,
        learnerProfileUsed: {
          profileType: learnerProfile?.profileType ?? "new_learner",
          namedMisconception: learnerProfile?.namedMisconception,
        },
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
