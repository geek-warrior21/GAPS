import { type DbClient, createStudentRepo, learningSessions, eq, desc } from "@gaps/db";
import type { SourceReference } from "@gaps/contracts";
import { scrubPii } from "@gaps/ai";
import type { ObjectiveSourcePack } from "../lesson/planner-source-pack";
import { isOpenTopicState, type OpenTopicState } from "./machine";
import { sanitizeTopic, significantTokens, topicSlug } from "./topics";

/**
 * Compact context summary of a returning learner's previous learning activity.
 *
 * Provenance distinguishes:
 * 1. `verified_belief`: Verified curriculum status from unassisted attempts via the belief reducer.
 * 2. `practice_observation`: Provisional observation from generated open-topic practice (never promotes mastery).
 * 3. `model_hypothesis`: Unverified conjecture proposed by an LLM in prior planning rounds (never a proven misconception).
 *
 * All context is strictly scoped to the authenticated student and the relevant objective.
 * Personal identifiers (name, username, student ID, class, school) are strictly excluded.
 */

export type EvidenceProvenance = "verified_belief" | "practice_observation" | "model_hypothesis";

export interface VerifiedBeliefContext {
  readonly conceptId: string;
  readonly status: string;
  readonly updatedAt?: string;
  readonly provenance: "verified_belief";
}

export interface PracticeObservationContext {
  readonly activityTitle: string;
  readonly activityType: string;
  readonly submittedAnswer: string;
  readonly isCorrect: boolean | null;
  readonly assistanceStatus: "independent" | "assisted";
  readonly timestamp: string;
  readonly provenance: "practice_observation";
}

export interface LearnerQuestionContext {
  readonly question: string;
  readonly answerSummary?: string;
  readonly activityTitle?: string;
  readonly askedAt: string;
}

export interface HelpRequestedContext {
  readonly kind: "another_way" | "try_again" | "question_assisted";
  readonly detail: string;
  readonly activityTitle?: string;
  readonly timestamp: string;
}

export interface ModelHypothesisContext {
  readonly kind: "suspected_misconception" | "proposed_prerequisite";
  readonly description: string;
  readonly observedCount: number;
  readonly provenance: "model_hypothesis";
}

export interface StoppingPointContext {
  readonly lastActivityTitle: string;
  readonly completedCount: number;
  readonly totalSteps: number;
  readonly savedAndPaused: boolean;
  readonly timestamp: string;
}

export interface CompactLearnerContext {
  readonly objectiveId: string;
  readonly topic: string;
  readonly verifiedBeliefs: readonly VerifiedBeliefContext[];
  readonly recentResponses: readonly PracticeObservationContext[];
  readonly helpRequested: readonly HelpRequestedContext[];
  readonly questionsAsked: readonly LearnerQuestionContext[];
  readonly modelHypotheses: readonly ModelHypothesisContext[];
  readonly stoppingPoint?: StoppingPointContext;
  readonly hasPriorHistory: boolean;
}

const MAX_RECENT_RESPONSES = 5;
const MAX_QUESTIONS = 3;
const MAX_HELP_REQUESTS = 3;
const MAX_MODEL_HYPOTHESES = 3;

function isSessionRelevant(
  session: typeof learningSessions.$inferSelect,
  targetSlug: string,
  targetTokens: Set<string>,
  targetObjectiveIds: Set<string>,
): boolean {
  const counters = session.counters as Record<string, unknown> | null;
  if (!counters) return false;
  const state = counters.openTopicState;
  if (!isOpenTopicState(state)) return false;

  // 1. Exact slug match
  if (state.slug === targetSlug) return true;

  // 2. Direct objective ID match
  const sessionTopicId = counters.topicId;
  if (typeof sessionTopicId === "string" && targetObjectiveIds.has(sessionTopicId)) return true;
  if (targetObjectiveIds.has(`open:${state.slug}`) || targetObjectiveIds.has(state.slug))
    return true;

  // 3. Significant token overlap (at least 1 meaningful token matches)
  const sessionTokens = significantTokens(`${state.title} ${state.topicText}`);
  const matchCount = sessionTokens.filter((t: string) => targetTokens.has(t)).length;
  if (matchCount >= 1) return true;

  return false;
}

/**
 * Builds a compact, anonymized summary of a learner's previous activity for an objective.
 * Guaranteed to contain zero student identifiers.
 */
export async function getCompactLearnerContext(
  studentId: string,
  rawTopic: string,
  sources: { references: SourceReference[]; packs: ObjectiveSourcePack[] },
  db: DbClient,
): Promise<CompactLearnerContext> {
  const topic = sanitizeTopic(rawTopic);
  const targetSlug = topicSlug(topic);
  const targetTokens = new Set(significantTokens(topic));
  const targetObjectiveIds = new Set(sources.packs.map((p) => p.objectiveId));
  const primaryObjectiveId = sources.packs[0]?.objectiveId ?? `open:${targetSlug}`;

  // 1. Verified beliefs (system-verified evidence from curriculum attempts)
  const studentRepo = createStudentRepo(studentId, db);
  const beliefs = await studentRepo.getConceptBeliefs();
  const verifiedBeliefs: VerifiedBeliefContext[] = beliefs
    .filter((b) => targetObjectiveIds.size === 0 || targetObjectiveIds.has(b.conceptId))
    .map((b) => ({
      conceptId: b.conceptId,
      status: b.status,
      updatedAt: (b.lastEvidenceAt ?? b.demonstratedAt ?? b.createdAt)?.toISOString(),
      provenance: "verified_belief" as const,
    }));

  // 2. Past learning sessions for this student only (principal-scoped)
  const sessionRows = await db
    .select()
    .from(learningSessions)
    .where(eq(learningSessions.studentId, studentId))
    .orderBy(desc(learningSessions.startedAt))
    .limit(20);

  const relevantSessions = sessionRows.filter((s) =>
    isSessionRelevant(s, targetSlug, targetTokens, targetObjectiveIds),
  );

  if (relevantSessions.length === 0) {
    return {
      objectiveId: primaryObjectiveId,
      topic,
      verifiedBeliefs,
      recentResponses: [],
      helpRequested: [],
      questionsAsked: [],
      modelHypotheses: [],
      hasPriorHistory: false,
    };
  }

  const recentResponses: PracticeObservationContext[] = [];
  const helpRequested: HelpRequestedContext[] = [];
  const questionsAsked: LearnerQuestionContext[] = [];
  const rawMisconceptions: Record<string, number> = {};
  const rawPrerequisites: Record<string, number> = {};

  let stoppingPoint: StoppingPointContext | undefined;

  for (let i = 0; i < relevantSessions.length; i++) {
    const session = relevantSessions[i];
    if (!session) continue;
    const counters = session.counters as Record<string, unknown>;
    const state = counters.openTopicState as OpenTopicState;
    const sessionTimestamp =
      (typeof counters.updatedAt === "string" ? counters.updatedAt : undefined) ??
      session.startedAt.toISOString();

    // Stopping point from the latest session
    if (i === 0 && state.steps.length > 0) {
      const lastStep = state.steps[state.steps.length - 1];
      if (lastStep) {
        stoppingPoint = {
          lastActivityTitle: lastStep.activity.title,
          completedCount: state.steps.filter((s) => s.resolvedAt).length,
          totalSteps: state.steps.length,
          savedAndPaused: Boolean(state.stoppingPointSaved || session.status === "active"),
          timestamp: sessionTimestamp,
        };
      }
    }

    // Tally model-proposed prerequisites and misconceptions (unverified hypotheses)
    for (const prereq of state.modelProposed?.prerequisites ?? []) {
      const cleaned = scrubPii(prereq).slice(0, 120);
      rawPrerequisites[cleaned] = (rawPrerequisites[cleaned] ?? 0) + 1;
    }
    for (const misc of state.modelProposed?.misconceptions ?? []) {
      const cleaned = scrubPii(misc).slice(0, 150);
      rawMisconceptions[cleaned] = (rawMisconceptions[cleaned] ?? 0) + 1;
    }

    // Inspect steps for responses, help requested, and Q&A
    for (const step of state.steps) {
      // Suspected misconception from step outcome
      if (step.outcome?.suspectedMisconception) {
        const cleaned = scrubPii(step.outcome.suspectedMisconception).slice(0, 150);
        rawMisconceptions[cleaned] = (rawMisconceptions[cleaned] ?? 0) + 1;
      }

      // Recent practice responses
      if (step.resolvedAt && step.outcome && recentResponses.length < MAX_RECENT_RESPONSES) {
        const isAssisted = (step.assistanceLevel ?? 0) > 0 || (step.priorMisses?.length ?? 0) > 0;
        recentResponses.push({
          activityTitle: step.activity.title,
          activityType: step.activity.type,
          submittedAnswer: scrubPii(String(step.outcome.submittedAnswer ?? "")).slice(0, 80),
          isCorrect: step.outcome.isCorrect ?? null,
          assistanceStatus: isAssisted ? "assisted" : "independent",
          timestamp: step.resolvedAt,
          provenance: "practice_observation",
        });
      }

      // Q&A history
      if (step.qa && step.qa.length > 0) {
        for (const qa of step.qa) {
          if (questionsAsked.length < MAX_QUESTIONS) {
            questionsAsked.push({
              question: scrubPii(qa.question).slice(0, 160),
              answerSummary: qa.answer ? scrubPii(qa.answer.slice(0, 120)) : undefined,
              activityTitle: step.activity.title,
              askedAt: qa.askedAt || sessionTimestamp,
            });
          }
        }
      }

      // Help requested
      if (helpRequested.length < MAX_HELP_REQUESTS) {
        if (step.priorMisses && step.priorMisses.length > 0) {
          const hadAnotherWay = step.priorMisses.some((m) => m.choice === "another_way");
          const hadTryAgain = step.priorMisses.some((m) => m.choice === "try_again");
          if (hadAnotherWay) {
            helpRequested.push({
              kind: "another_way",
              detail: 'Learner requested "Show me another way" (representation shift)',
              activityTitle: step.activity.title,
              timestamp: step.resolvedAt || sessionTimestamp,
            });
          } else if (hadTryAgain) {
            helpRequested.push({
              kind: "try_again",
              detail: 'Learner chose "Let me try again"',
              activityTitle: step.activity.title,
              timestamp: step.resolvedAt || sessionTimestamp,
            });
          }
        } else if (step.assistanceLevel > 0) {
          helpRequested.push({
            kind: "question_assisted",
            detail: "Learner asked tutor for assistance during practice check",
            activityTitle: step.activity.title,
            timestamp: step.resolvedAt || sessionTimestamp,
          });
        }
      }
    }
  }

  // Model hypotheses (explicitly unverified model conjectures)
  const modelHypotheses: ModelHypothesisContext[] = [];
  for (const [descText, count] of Object.entries(rawMisconceptions).slice(
    0,
    MAX_MODEL_HYPOTHESES,
  )) {
    modelHypotheses.push({
      kind: "suspected_misconception",
      description: descText,
      observedCount: count,
      provenance: "model_hypothesis",
    });
  }
  for (const [descText, count] of Object.entries(rawPrerequisites).slice(0, 2)) {
    if (modelHypotheses.length < MAX_MODEL_HYPOTHESES) {
      modelHypotheses.push({
        kind: "proposed_prerequisite",
        description: descText,
        observedCount: count,
        provenance: "model_hypothesis",
      });
    }
  }

  return {
    objectiveId: primaryObjectiveId,
    topic,
    verifiedBeliefs,
    recentResponses,
    helpRequested,
    questionsAsked,
    modelHypotheses,
    stoppingPoint,
    hasPriorHistory: true,
  };
}

/**
 * Formats compact learner context for injection into the planner prompt.
 * Contains zero personal identifiers; strictly communicates learning context and provenance.
 */
export function formatLearnerContextForPrompt(ctx?: CompactLearnerContext): string {
  if (!ctx || !ctx.hasPriorHistory) {
    return "PRIOR LEARNER CONTEXT: This is a new learner with no previous sessions on this topic.";
  }

  const sections: string[] = [
    `PRIOR LEARNER CONTEXT (for objective: ${ctx.objectiveId})`,
    "Use this context to choose an appropriate opening or fresh application question.",
    "Do NOT treat past observations as permanent labels; do not declare a misconception from a single answer.",
  ];

  if (ctx.verifiedBeliefs.length > 0) {
    sections.push(
      "Verified Curriculum Beliefs (grounded in curriculum attempts via belief reducer):",
      ...ctx.verifiedBeliefs.map(
        (b) =>
          `  - [verified_belief] ${b.conceptId}: ${b.status}${b.updatedAt ? ` (at ${b.updatedAt})` : ""}`,
      ),
    );
  }

  if (ctx.recentResponses.length > 0) {
    sections.push(
      "Recent Practice Observations (from generated practice; not mastery evidence):",
      ...ctx.recentResponses.map((r) => {
        const verdict =
          r.isCorrect === true
            ? "correct"
            : r.isCorrect === false
              ? "not yet correct"
              : "submitted";
        return `  - [practice_observation] "${r.activityTitle}" (${r.activityType}): ${verdict}; answer="${r.submittedAnswer}" (${r.assistanceStatus}) [${r.timestamp}]`;
      }),
    );
  }

  if (ctx.questionsAsked.length > 0) {
    sections.push(
      "Questions Asked by Learner in Prior Session:",
      ...ctx.questionsAsked.map(
        (q) =>
          `  - "${q.question}"${q.activityTitle ? ` (during "${q.activityTitle}")` : ""} [at ${q.askedAt}]`,
      ),
    );
  }

  if (ctx.helpRequested.length > 0) {
    sections.push(
      "Help Requested by Learner in Prior Session:",
      ...ctx.helpRequested.map(
        (h) =>
          `  - ${h.detail}${h.activityTitle ? ` (during "${h.activityTitle}")` : ""} [at ${h.timestamp}]`,
      ),
    );
  }

  if (ctx.stoppingPoint) {
    sections.push(
      `Stopping Point: Paused at "${ctx.stoppingPoint.lastActivityTitle}" (${ctx.stoppingPoint.completedCount}/${ctx.stoppingPoint.totalSteps} steps completed) [${ctx.stoppingPoint.timestamp}]`,
    );
  }

  if (ctx.modelHypotheses.length > 0) {
    sections.push(
      "Prior Model Hypotheses (unverified model conjectures; do not treat as permanent labels or facts; single answers do NOT establish a misconception):",
      ...ctx.modelHypotheses.map(
        (m) =>
          `  - [model_hypothesis] ${m.kind}: "${m.description}" (observed in ${m.observedCount} prior session/step)`,
      ),
    );
  }

  return sections.join("\n");
}
