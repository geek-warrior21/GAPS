import type {
  LessonActivity,
  LessonContentStatus,
  LessonProgressStage,
  LessonQA,
  LessonTeachingAction,
  SubjectId,
  TeachingAssessedResponse,
  TeachingDecisionInput,
} from "@gaps/contracts";
import { LessonActivitySchema } from "@gaps/contracts";
import { TeachingPolicyEngine, isSupportAction } from "../teaching/policy";
import { numericAnswersEqual, parseNumericAnswer } from "./arithmetic";
import { type AcceptedStep, type AnswerVerification, GENERATABLE_ACTIONS } from "./validation";

/**
 * Pure state machine for an open-topic lesson. It has no I/O and no model
 * access: the caller supplies generated steps that already passed validation.
 *
 * Everything here is provisional practice. An open-topic lesson has no concept
 * in the curriculum graph, records no attempts and never reaches the belief
 * reducer, so it cannot establish mastery whatever the model says.
 */

export const OPEN_TOPIC_VERSION = "open-topic-1.0";
export const OPEN_TOPIC_POLICY_VERSION = "open-topic-rules-1.0";

/** Unassisted correct answers in a row that close a practice round. */
export const PRACTICE_ROUND_STREAK = 3;
/** Hard cap on steps (and so on model calls) in one lesson. */
export const MAX_OPEN_TOPIC_STEPS = 14;

export type OpenStepRole = "teach" | "assessment" | "diagnostic" | "pause" | "closing";

export interface OpenStepDecision {
  /** The model's stated reason. Unverified prose, kept for the developer trace. */
  rationale: string;
  eligibleActions: LessonTeachingAction[];
  lessonStage: LessonProgressStage | null;
  /** Suspected by the model for each choice. Not verified misconception evidence. */
  suspectedMisconceptions: Record<string, string>;
  idealInteraction: string | null;
  usedSourceIds: string[];
  origin: "generated" | "server";
  policyVersion: string;
  /** Short decision reason explaining why this activity capability was selected. */
  decisionReason?: string;
}

export interface OpenStepOutcome {
  submittedAnswer: string;
  isCorrect?: boolean;
  /** The model's suspicion for the chosen distractor, if it gave one. */
  suspectedMisconception: string | null;
  /** Always false: open-topic responses are practice, never belief evidence. */
  countedAsEvidence: false;
  feedback: string;
}

export type OpenMissChoice = "try_again" | "another_way";

export interface OpenMissRecord {
  submittedAnswer: string;
  feedback: string;
  at: string;
  /** True only if the feedback already revealed the answer. */
  answerRevealed: boolean;
  choice?: OpenMissChoice;
  chosenAt?: string;
}

export interface OpenStep {
  seq: number;
  action: LessonTeachingAction;
  role: OpenStepRole;
  activity: LessonActivity;
  assistanceLevel: 0 | 1;
  verification?: AnswerVerification;
  decision: OpenStepDecision;
  deliveredAt: string;
  response?: unknown;
  outcome?: OpenStepOutcome;
  resolvedAt?: string;
  /** Present while the learner is choosing "Let me try again" vs "Show me another way". */
  missPending?: OpenMissRecord;
  /** Prior misses on this same question before retry or resolution. */
  priorMisses?: OpenMissRecord[];
  /** Explicit learner choice that resolved a missed question. */
  missChoice?: OpenMissChoice;
  /** Questions asked by the learner on this activity and their answers. */
  qa?: LessonQA[];
}

export interface OpenTopicState {
  version: string;
  /** The learner's request, with contact details removed. */
  topicText: string;
  level: number;
  title: string;
  subject: SubjectId;
  learningGoal: string;
  curiosityQuestion?: string;
  slug: string;
  /** Proposed by the model. Not verified curriculum relationships. */
  modelProposed: { prerequisites: string[]; misconceptions: string[] };
  contentStatus: LessonContentStatus;
  generator: { provider: string; model: string };
  steps: OpenStep[];
  /** Accepted opening steps not yet delivered. */
  queue: AcceptedStep[];
  remediationCycles: number;
  round: number;
  stoppingPointSaved: boolean;
  /** The last response is saved but the next step could not be prepared. */
  awaitingNextStep: boolean;
}

export function isOpenTopicState(value: unknown): value is OpenTopicState {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<OpenTopicState>;
  return (
    typeof v.version === "string" &&
    typeof v.topicText === "string" &&
    typeof v.title === "string" &&
    Array.isArray(v.steps) &&
    Array.isArray(v.queue) &&
    v.steps.every(
      (s) =>
        typeof s === "object" && s !== null && LessonActivitySchema.safeParse(s.activity).success,
    )
  );
}

export function currentOpenStep(state: OpenTopicState): OpenStep | undefined {
  return state.steps[state.steps.length - 1];
}

export interface PredictionSummary {
  prompt: string;
  selectedChoiceId: string;
  selectedChoiceText: string | null;
  otherChoiceTexts: string[];
  /** Soft teaching clue only: never sets isCorrect, a misconception, or mastery. */
  matchedExpected: boolean;
  observationShown: string;
  explanationShown: string;
}

/**
 * Extracts what the learner chose and what observation was already revealed for
 * a resolved `predict_and_observe` step. Topic-agnostic for maths and science.
 */
export function summarizePredictionStep(step: OpenStep): PredictionSummary | null {
  const config = step.activity.config;
  if (config.type !== "predict_and_observe" || !step.outcome) return null;
  const selectedChoiceId = step.outcome.submittedAnswer.trim();
  const chosen = config.predictionChoices.find((c) => c.id === selectedChoiceId) ?? null;
  return {
    prompt: config.prompt,
    selectedChoiceId,
    selectedChoiceText: chosen?.text ?? null,
    otherChoiceTexts: config.predictionChoices
      .filter((c) => c.id !== selectedChoiceId)
      .map((c) => c.text),
    matchedExpected: chosen?.isExpected === true,
    observationShown: config.observationReveal.expectedObservation,
    explanationShown: config.observationReveal.explanation,
  };
}

export interface AnotherWayContext {
  questionPrompt: string;
  submittedAnswerText: string;
  learnerChoiceLabel: "Show me another way" | "Let me try again";
  answerRevealed: boolean;
  explanationsSeen: string[];
}

/** Collects explanations/observations already shown in this lesson (topic-agnostic). */
export function summarizeExplanationsSeen(state: OpenTopicState): string[] {
  const seen: string[] = [];
  for (const s of state.steps) {
    const cfg = s.activity.config;
    if (cfg.type === "intro") {
      seen.push(`${cfg.headline}: ${cfg.body}`);
    } else if (cfg.type === "predict_and_observe" && s.outcome) {
      seen.push(
        `${cfg.observationReveal.expectedObservation} ${cfg.observationReveal.explanation}`.trim(),
      );
    } else if (cfg.type === "number_line" && s.outcome) {
      seen.push(`${cfg.prompt}: ${cfg.explanation}`.trim());
    } else if (cfg.type === "sorting" && s.outcome) {
      seen.push(`${cfg.prompt}: ${cfg.explanation}`.trim());
    }
  }
  return seen;
}

/**
 * Extracts context for the planner when a learner missed a generated practice
 * question and explicitly chose "Show me another way" (or retried after a
 * revealed answer). Topic-agnostic for maths and science.
 */
export function summarizeAnotherWayContext(state: OpenTopicState): AnotherWayContext | null {
  const last = currentOpenStep(state);
  if (!last || !last.outcome || last.outcome.isCorrect !== false) return null;
  if (last.missChoice !== "another_way" && last.missChoice !== "try_again") return null;
  const cfg = last.activity.config;
  if (cfg.type !== "independent_check" && cfg.type !== "number_line" && cfg.type !== "sorting") {
    return null;
  }

  const submitted = last.outcome.submittedAnswer;
  const choiceText =
    cfg.type === "independent_check" && cfg.questionType === "choice"
      ? (cfg.choices ?? []).find((c) => c.id === submitted)?.text
      : undefined;
  const latestMiss = last.priorMisses?.at(-1);

  return {
    questionPrompt:
      cfg.type === "number_line"
        ? cfg.question || cfg.prompt
        : cfg.type === "sorting"
          ? cfg.prompt
          : cfg.prompt,
    submittedAnswerText: choiceText ? `${submitted} ("${choiceText}")` : submitted,
    learnerChoiceLabel:
      last.missChoice === "another_way" ? "Show me another way" : "Let me try again",
    answerRevealed: latestMiss?.answerRevealed === true,
    explanationsSeen: summarizeExplanationsSeen(state),
  };
}

export function isOpenClosingStep(step: OpenStep): boolean {
  return step.role === "closing";
}

function practiceStreak(state: OpenTopicState): number {
  let streak = 0;
  for (let i = state.steps.length - 1; i >= 0; i--) {
    const step = state.steps[i]!;
    if (step.role !== "assessment" || !step.outcome) continue;
    if (step.outcome.isCorrect && step.assistanceLevel === 0) streak += 1;
    else break;
  }
  return streak;
}

function nextCheckAssistanceLevel(state: OpenTopicState): 0 | 1 {
  let sawAssessment = false;
  let support = false;
  for (let i = state.steps.length - 1; i >= 0; i--) {
    const step = state.steps[i]!;
    if (step.role === "assessment") {
      sawAssessment = true;
      break;
    }
    if (isSupportAction(step.action)) support = true;
  }
  return sawAssessment && support ? 1 : 0;
}

export function buildOpenPolicyInput(state: OpenTopicState): TeachingDecisionInput {
  const responses: TeachingAssessedResponse[] = [];
  for (const step of state.steps) {
    if (!step.outcome || (step.role !== "assessment" && step.role !== "diagnostic")) continue;
    responses.push({
      activityId: step.activity.id,
      conceptId: `open:${state.slug}`,
      submittedAnswer: step.outcome.submittedAnswer,
      isCorrect: step.outcome.isCorrect === true,
      assistanceLevel: step.assistanceLevel,
      // No verified misconception mapping exists for generated questions, so an
      // error is never treated as a definite misconception.
      misconceptionDetected: null,
      ambiguousError: step.outcome.isCorrect !== true,
      kind: step.role,
      timestamp: step.resolvedAt ?? step.deliveredAt,
    });
  }
  return {
    objectiveId: `open:${state.slug}`,
    prerequisites: [],
    recentAssessedResponses: responses,
    assistanceHistory: {},
    previouslyDeliveredActivities: state.steps.map((s) => ({
      id: s.activity.id,
      type: s.activity.type,
      title: s.activity.title,
      action: s.action,
      timestamp: s.deliveredAt,
    })),
    availableActivityTypes: [
      "intro",
      "interactive_manipulation",
      "predict_and_observe",
      "guided_practice",
      "independent_check",
      "stopping_point",
      "number_line",
      "sorting",
    ],
    remediationCycleCount: state.remediationCycles,
    subject: state.subject,
    level: state.level,
    // Deliberately absent: with no belief status the shared policy can never
    // make "advance" eligible for an open topic.
  };
}

export type OpenPolicyDecision =
  | { kind: "pause"; stage: LessonProgressStage; rationale: string }
  | { kind: "close"; rationale: string }
  | {
      kind: "generate";
      eligibleActions: LessonTeachingAction[];
      recommendedAction: LessonTeachingAction;
      /** True when the next question is a probe to tell a slip from a gap. */
      isDiagnostic: boolean;
      stage: LessonProgressStage | null;
      policyRationale: string;
    };

/** The shared teaching policy, bounded for a practice-only generated lesson. */
export function evaluateOpenPolicy(state: OpenTopicState): OpenPolicyDecision {
  if (practiceStreak(state) >= PRACTICE_ROUND_STREAK) {
    return {
      kind: "close",
      rationale: `${PRACTICE_ROUND_STREAK} unassisted practice answers in a row were correct. The practice round closes. This is provisional practice feedback and is not recorded as mastery.`,
    };
  }
  if (state.steps.length >= MAX_OPEN_TOPIC_STEPS) {
    return { kind: "close", rationale: `Step limit of ${MAX_OPEN_TOPIC_STEPS} reached.` };
  }

  const policy = TeachingPolicyEngine.evaluatePolicy(buildOpenPolicyInput(state));
  if (policy.recommendedAction === "pause") {
    return {
      kind: "pause",
      stage: policy.evidence.lessonStage ?? "paused",
      rationale: policy.evidence.rationale,
    };
  }

  const generatable: readonly LessonTeachingAction[] = GENERATABLE_ACTIONS;
  const eligibleActions = policy.eligibleActions.filter((a) => generatable.includes(a));
  if (eligibleActions.length === 0) {
    return { kind: "close", rationale: "No generatable action is eligible." };
  }

  // Right after a missed generated practice question where the learner explicitly
  // chose "Show me another way", ask the planner for a different representation
  // or concrete example (explain / demonstrate / explore), never repeating the
  // explanation they already saw. Bounded remediation (pause above) still holds.
  const lastStep = currentOpenStep(state);
  const anotherWay = summarizeAnotherWayContext(state);
  if (anotherWay) {
    if (anotherWay.learnerChoiceLabel === "Show me another way") {
      return {
        kind: "generate",
        eligibleActions: ["explain", "demonstrate", "explore"],
        recommendedAction: "explain",
        isDiagnostic: false,
        stage: "remediating",
        policyRationale:
          "The learner missed a generated practice question and chose 'Show me another way'. Present a different representation or concrete example using a supported component, building on the explanation they already saw, then follow with a fresh assisted question.",
      };
    }
    if (anotherWay.answerRevealed) {
      return {
        kind: "generate",
        eligibleActions: ["independent_check"],
        recommendedAction: "independent_check",
        isDiagnostic: false,
        stage: "remediating",
        policyRationale:
          "The learner chose to try again after the answer was already revealed. Offer a fresh equivalent question rather than treating a repeat as an independent attempt.",
      };
    }
  }

  // Right after a predict_and_observe step (outside assessed-error remediation),
  // let the planner choose any supported follow-up (comparison, short explanation,
  // or new case) from the meaning of the learner's choice. A single prediction is
  // a clue for teaching only: never a misconception, never mastery evidence.
  const lastPrediction = lastStep ? summarizePredictionStep(lastStep) : null;
  if (lastPrediction && policy.evidence.lessonStage !== "remediating") {
    const predictionEligible: LessonTeachingAction[] = Array.from(
      new Set<LessonTeachingAction>([
        ...eligibleActions,
        "explore",
        "explain",
        "demonstrate",
        "independent_check",
      ]),
    ).filter((a) => generatable.includes(a));
    return {
      kind: "generate",
      eligibleActions: predictionEligible,
      recommendedAction: lastPrediction.matchedExpected ? "independent_check" : "explore",
      isDiagnostic: false,
      stage: policy.evidence.lessonStage ?? "teaching",
      policyRationale: lastPrediction.matchedExpected
        ? "The learner's prediction aligned with the observation. Offer a new case where they can apply that reasoning (or a brief explanation if helpful). A single prediction is a clue for teaching only and never establishes mastery."
        : "The learner's prediction differed from the observation. Offer a concrete comparison or brief explanation that helps them test their idea against what was observed. A single prediction is a clue for teaching only and never establishes a misconception or changes mastery.",
    };
  }

  return {
    kind: "generate",
    eligibleActions,
    recommendedAction: eligibleActions.includes(policy.recommendedAction)
      ? policy.recommendedAction
      : eligibleActions[0]!,
    isDiagnostic:
      policy.evidence.isAmbiguous === true && policy.recommendedAction === "independent_check",
    stage: policy.evidence.lessonStage ?? null,
    policyRationale: policy.evidence.rationale,
  };
}

function withId(activity: LessonActivity, seq: number): LessonActivity {
  return { ...activity, id: `act_o${seq}_${activity.type}` };
}

/** Appends a validated generated step, fixing its role and assistance level now. */
export function appendGeneratedStep(
  state: OpenTopicState,
  accepted: AcceptedStep,
  decision: Extract<OpenPolicyDecision, { kind: "generate" }>,
  now: Date = new Date(),
): OpenTopicState {
  const seq = state.steps.length + 1;
  const isCheck = accepted.action === "independent_check";
  const role: OpenStepRole = isCheck
    ? decision.isDiagnostic
      ? "diagnostic"
      : "assessment"
    : "teach";
  const previous = currentOpenStep(state);
  const answersAnError =
    previous?.outcome?.isCorrect === false &&
    (previous.role === "assessment" || previous.role === "diagnostic");

  const step: OpenStep = {
    seq,
    action: accepted.action,
    role,
    activity: withId(accepted.activity, seq),
    assistanceLevel: role === "assessment" ? nextCheckAssistanceLevel(state) : 0,
    ...(accepted.verification ? { verification: accepted.verification } : {}),
    decision: {
      rationale: accepted.rationale,
      decisionReason: accepted.rationale,
      eligibleActions: [...decision.eligibleActions],
      lessonStage: decision.stage,
      suspectedMisconceptions: { ...accepted.suspectedMisconceptions },
      idealInteraction: accepted.idealInteraction,
      usedSourceIds: [...accepted.usedSourceIds],
      origin: "generated",
      policyVersion: OPEN_TOPIC_POLICY_VERSION,
    },
    deliveredAt: now.toISOString(),
  };
  return {
    ...state,
    steps: [...state.steps, step],
    awaitingNextStep: false,
    remediationCycles:
      answersAnError && isSupportAction(accepted.action)
        ? state.remediationCycles + 1
        : state.remediationCycles,
  };
}

/** Pause and closing steps are written by the server and are the same for every topic. */
export function appendServerStep(
  state: OpenTopicState,
  kind: "pause" | "closing",
  rationale: string,
  now: Date = new Date(),
): OpenTopicState {
  const seq = state.steps.length + 1;
  const activity: LessonActivity =
    kind === "pause"
      ? {
          id: `act_o${seq}_stopping_point`,
          type: "stopping_point",
          title: "Let's pause here",
          instructions: "Take a short break. Your progress is saved.",
          config: {
            type: "stopping_point",
            headline: "Let's Pause for Now",
            body: `Some ideas in "${state.title}" are still settling, and that is fine. A short break often helps. You can come back and carry on from here.`,
            recommendation:
              "Save and finish for now, or continue with a fresh explanation when you are ready.",
          },
        }
      : {
          id: `act_o${seq}_stopping_point`,
          type: "stopping_point",
          title: "Practice round complete",
          instructions: "You have finished this practice round.",
          config: {
            type: "stopping_point",
            headline: "Practice Round Complete",
            body: `You practised "${state.title}". This lesson was a generated preview, so it is practice only: it does not change your GapMap or count as mastery.`,
            recommendation: "Come back to this topic any time for another practice round.",
          },
        };
  const step: OpenStep = {
    seq,
    action: "pause",
    role: kind,
    activity,
    assistanceLevel: 0,
    decision: {
      rationale,
      decisionReason: rationale,
      eligibleActions: ["pause"],
      lessonStage: kind === "pause" ? "paused" : "consolidating",
      suspectedMisconceptions: {},
      idealInteraction: null,
      usedSourceIds: [],
      origin: "server",
      policyVersion: OPEN_TOPIC_POLICY_VERSION,
    },
    deliveredAt: now.toISOString(),
  };
  return { ...state, steps: [...state.steps, step], awaitingNextStep: false };
}

export class OpenResponseError extends Error {}

function extractAnswer(response: unknown): string {
  if (typeof response === "string") return response;
  if (typeof response === "number") return String(response);
  if (typeof response === "object" && response !== null) {
    const r = response as {
      answer?: unknown;
      choiceId?: unknown;
      value?: unknown;
      position?: unknown;
      currentPosition?: unknown;
      mapping?: unknown;
      placements?: unknown;
    };
    if (typeof r.answer === "string") return r.answer;
    if (typeof r.answer === "number") return String(r.answer);
    if (typeof r.choiceId === "string") return r.choiceId;
    if (typeof r.value === "string") return r.value;
    if (typeof r.value === "number") return String(r.value);
    if (typeof r.position === "number") return String(r.position);
    if (typeof r.currentPosition === "number") return String(r.currentPosition);
    if (typeof r.mapping === "object" && r.mapping !== null) return JSON.stringify(r.mapping);
    if (typeof r.placements === "object" && r.placements !== null)
      return JSON.stringify(r.placements);
    if (typeof r.answer === "object" && r.answer !== null) return JSON.stringify(r.answer);
  }
  return "";
}

/**
 * Grades a response on the server. Choice answers are compared with the key;
 * numeric answers are compared as exact rationals. The feedback is provisional:
 * the key is the model's own unless `verification` says the server recomputed it.
 */
export function gradeOpenStep(step: OpenStep, response: unknown): OpenStepOutcome {
  const config = step.activity.config;
  if (config.type === "predict_and_observe") {
    const submitted = extractAnswer(response).trim();
    const ids = config.predictionChoices.map((c) => c.id);
    if (!ids.includes(submitted)) {
      throw new OpenResponseError("Choose one of the prediction options shown for this step.");
    }
    return {
      // Prediction choices are structural option ids only (never free text),
      // never graded, never establish a misconception, and never count as mastery evidence.
      submittedAnswer: submitted.slice(0, 32),
      suspectedMisconception: null,
      countedAsEvidence: false,
      feedback: "Saved.",
    };
  }
  if (config.type === "number_line") {
    const submitted = extractAnswer(response).trim();
    if (!submitted) {
      throw new OpenResponseError("Please answer the question before submitting.");
    }
    let isCorrect: boolean;
    if (config.questionType === "choice") {
      const ids = (config.choices ?? []).map((c) => c.id);
      if (!ids.includes(submitted)) {
        throw new OpenResponseError("Choose one of the answers shown for this question.");
      }
      isCorrect = submitted === config.correctAnswer;
    } else {
      if (!parseNumericAnswer(submitted)) {
        throw new OpenResponseError("Type your answer as a number, like -3, 2.5 or 3/4.");
      }
      isCorrect = numericAnswersEqual(submitted, config.correctAnswer);
    }
    return {
      submittedAnswer: submitted.slice(0, 32),
      isCorrect,
      suspectedMisconception: isCorrect
        ? null
        : (step.decision.suspectedMisconceptions[submitted] ?? null),
      countedAsEvidence: false,
      feedback: isCorrect
        ? config.explanation
        : "Not yet. Look at where the steps take you on the number line.",
    };
  }
  if (config.type === "sorting") {
    const submittedMapping: Record<string, string> = {};
    if (typeof response === "object" && response !== null) {
      const r = response as Record<string, unknown>;
      const rawMap = r.mapping ?? r.placements ?? (typeof r.answer === "object" ? r.answer : null);
      if (rawMap && typeof rawMap === "object") {
        for (const [k, v] of Object.entries(rawMap as Record<string, unknown>)) {
          if (typeof v === "string") submittedMapping[k] = v;
        }
      } else if (typeof r.answer === "string") {
        try {
          const parsed = JSON.parse(r.answer);
          if (parsed && typeof parsed === "object") {
            for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
              if (typeof v === "string") submittedMapping[k] = v;
            }
          }
        } catch {
          // not JSON
        }
      }
    } else if (typeof response === "string") {
      try {
        const parsed = JSON.parse(response);
        if (parsed && typeof parsed === "object") {
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof v === "string") submittedMapping[k] = v;
          }
        }
      } catch {
        // not JSON
      }
    }

    const itemIds = config.items.map((i) => i.id);
    const groupIds = new Set(config.groups.map((g) => g.id));
    const unplaced = itemIds.filter(
      (id) => !submittedMapping[id] || !groupIds.has(submittedMapping[id]),
    );
    if (unplaced.length > 0) {
      throw new OpenResponseError("Please place every item into a group before checking.");
    }

    const misplacedItems: string[] = [];
    for (const itemId of itemIds) {
      const expectedGroup = config.correctMapping[itemId];
      if (submittedMapping[itemId] !== expectedGroup) {
        misplacedItems.push(itemId);
      }
    }

    const isCorrect = misplacedItems.length === 0;

    let feedback: string;
    if (isCorrect) {
      feedback = config.explanation;
    } else {
      const specificHints: string[] = [];
      if (config.itemFeedback) {
        for (const itemId of misplacedItems) {
          if (config.itemFeedback[itemId]) {
            specificHints.push(config.itemFeedback[itemId]);
          }
        }
      }
      if (specificHints.length > 0) {
        feedback = `Not yet. ${specificHints[0]}`;
      } else {
        const firstMisplacedId = misplacedItems[0];
        const firstMisplaced = firstMisplacedId
          ? config.items.find((i) => i.id === firstMisplacedId)
          : undefined;
        const placedGroupId = firstMisplacedId ? submittedMapping[firstMisplacedId] : undefined;
        const placedGroup = placedGroupId
          ? config.groups.find((g) => g.id === placedGroupId)
          : undefined;
        if (firstMisplaced && placedGroup) {
          feedback = `Not yet. Reconsider ${firstMisplaced.text} in ${placedGroup.label}. Think about its properties.`;
        } else {
          feedback = "Not yet. Reconsider which group each item belongs to.";
        }
      }
    }

    return {
      submittedAnswer: JSON.stringify(submittedMapping).slice(0, 160),
      isCorrect,
      suspectedMisconception: isCorrect
        ? null
        : (step.decision.suspectedMisconceptions[misplacedItems[0] ?? ""] ?? null),
      countedAsEvidence: false,
      feedback,
    };
  }
  if (config.type !== "independent_check") {
    return {
      // Teaching steps store a short structural value only, never free text.
      submittedAnswer: extractAnswer(response)
        .replace(/[^\w/.\- ]/g, "")
        .slice(0, 32),
      suspectedMisconception: null,
      countedAsEvidence: false,
      feedback: "Saved.",
    };
  }

  const submitted = extractAnswer(response).trim();
  let isCorrect: boolean;
  if (config.questionType === "choice") {
    const ids = (config.choices ?? []).map((c) => c.id);
    if (!ids.includes(submitted)) {
      throw new OpenResponseError("Choose one of the answers shown for this question.");
    }
    isCorrect = submitted === config.correctAnswer;
  } else {
    if (!parseNumericAnswer(submitted)) {
      throw new OpenResponseError("Type your answer as a number, like -3, 2.5 or 3/4.");
    }
    isCorrect = numericAnswersEqual(submitted, config.correctAnswer);
  }

  return {
    submittedAnswer: submitted.slice(0, 32),
    isCorrect,
    suspectedMisconception: isCorrect
      ? null
      : (step.decision.suspectedMisconceptions[submitted] ?? null),
    countedAsEvidence: false,
    feedback: isCorrect
      ? config.explanation
      : "Not yet. Let's look at this idea again from another angle.",
  };
}

export const MISS_CHOICE_FEEDBACK =
  "Not yet. You can try this question again, or ask to see it another way.";

/**
 * Records a first missed answer on an open-topic practice check without
 * resolving the step or calling the planner yet, so the learner can choose
 * "Let me try again" or "Show me another way" (persisted across refresh).
 */
export function recordPendingMiss(
  state: OpenTopicState,
  response: unknown,
  outcome: OpenStepOutcome,
  now: Date = new Date(),
): OpenTopicState {
  const steps = [...state.steps];
  const last = steps[steps.length - 1];
  if (!last) return state;
  const feedback = outcome.feedback || MISS_CHOICE_FEEDBACK;
  const record: OpenMissRecord = {
    submittedAnswer: outcome.submittedAnswer,
    feedback,
    at: now.toISOString(),
    // Open-topic miss feedback never reveals the answer key.
    answerRevealed: false,
  };
  steps[steps.length - 1] = {
    ...last,
    response,
    missPending: record,
  };
  return { ...state, steps };
}

/**
 * Applies "Let me try again" when the answer was NOT revealed: moves the
 * pending miss into priorMisses and returns the learner to the same question
 * with zero planner calls.
 */
export function applyTryAgainChoice(state: OpenTopicState, now: Date = new Date()): OpenTopicState {
  const steps = [...state.steps];
  const last = steps[steps.length - 1];
  if (!last?.missPending) return state;
  const recorded: OpenMissRecord = {
    ...last.missPending,
    choice: "try_again",
    chosenAt: now.toISOString(),
  };
  const { missPending: _cleared, ...rest } = last;
  void _cleared;
  steps[steps.length - 1] = {
    ...rest,
    priorMisses: [...(last.priorMisses ?? []), recorded],
  };
  return { ...state, steps };
}

/**
 * Resolves a pending miss with the learner's explicit choice ("another_way",
 * or "try_again" if an answer was already revealed so the planner supplies a
 * fresh equivalent question).
 */
export function resolveMissWithChoice(
  state: OpenTopicState,
  choice: OpenMissChoice,
  now: Date = new Date(),
): OpenTopicState {
  const steps = [...state.steps];
  const last = steps[steps.length - 1];
  if (!last?.missPending) return state;
  const pending = last.missPending;
  const recorded: OpenMissRecord = {
    ...pending,
    choice,
    chosenAt: now.toISOString(),
  };
  const outcome: OpenStepOutcome = {
    submittedAnswer: pending.submittedAnswer,
    isCorrect: false,
    suspectedMisconception: last.decision.suspectedMisconceptions[pending.submittedAnswer] ?? null,
    countedAsEvidence: false,
    feedback:
      choice === "another_way"
        ? "Let's look at this idea another way."
        : "Not yet. Let's try a fresh question on this idea.",
  };
  const { missPending: _cleared, ...rest } = last;
  void _cleared;
  steps[steps.length - 1] = {
    ...rest,
    priorMisses: [...(last.priorMisses ?? []), recorded],
    missChoice: choice,
    outcome,
    resolvedAt: now.toISOString(),
  };
  return { ...state, steps };
}

export function resolveOpenStep(
  state: OpenTopicState,
  response: unknown,
  outcome: OpenStepOutcome,
  now: Date = new Date(),
): OpenTopicState {
  const steps = [...state.steps];
  const last = steps[steps.length - 1];
  if (!last) return state;
  const { missPending: _cleared, ...rest } = last;
  void _cleared;
  steps[steps.length - 1] = { ...rest, response, outcome, resolvedAt: now.toISOString() };
  const continuedAfterPause = last.role === "pause";
  return {
    ...state,
    steps,
    ...(continuedAfterPause
      ? { remediationCycles: 0, round: state.round + 1, stoppingPointSaved: false }
      : {}),
  };
}

/**
 * The opening queue is used only while the lesson is going to plan: the queued
 * action must still be eligible and the last answer must not have been missed.
 * Otherwise the queue is dropped and the next step is chosen from the response.
 */
export function takeQueuedStep(
  state: OpenTopicState,
  decision: Extract<OpenPolicyDecision, { kind: "generate" }>,
): { state: OpenTopicState; accepted: AcceptedStep } | null {
  const next = state.queue[0];
  const last = currentOpenStep(state);
  const lastMissed = last?.outcome?.isCorrect === false;
  const lastPrediction = last ? summarizePredictionStep(last) : null;
  const predictionDiverged = lastPrediction !== null && !lastPrediction.matchedExpected;
  if (
    !next ||
    lastMissed ||
    predictionDiverged ||
    decision.isDiagnostic ||
    !decision.eligibleActions.includes(next.action)
  ) {
    return null;
  }
  return { state: { ...state, queue: state.queue.slice(1) }, accepted: next };
}
