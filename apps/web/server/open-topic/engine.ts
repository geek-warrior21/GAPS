import { z } from "zod";
import type { LessonTeachingAction, SourceReference, SubjectId } from "@gaps/contracts";
import { SubjectIdSchema } from "@gaps/contracts";
import type { GenerateFailureReason, GenerateRequest, GenerateResult } from "@gaps/ai";
import type { ObjectiveSourcePack } from "../lesson/planner-source-pack";
import { type CompactLearnerContext, formatLearnerContextForPrompt } from "./learner-context";
import {
  type OpenPolicyDecision,
  type OpenTopicState,
  currentOpenStep,
  summarizeAnotherWayContext,
  summarizePredictionStep,
} from "./machine";
import {
  type AcceptedStep,
  GeneratedStepSchema,
  type ValidationContext,
  validateGeneratedStep,
} from "./validation";

/**
 * The model side of open-topic teaching.
 *
 * The model is given the learning goal, the learner's level, what the learner
 * has done in this lesson, any approved sources, and the catalogue of tested
 * activity components. It answers with configuration for those components. The
 * server validates every answer; one corrected retry is allowed, after which
 * the step fails and the learner is offered a retry.
 *
 * Nothing sent to the model identifies a learner: no name, username, school,
 * class or account id. The topic text has contact details removed beforehand.
 */

export interface TextGenerator {
  readonly providerName: string;
  readonly model: string;
  generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>>;
  /** Provider moderation of the learner's topic text, when the provider has it. */
  isFlagged?(text: string): Promise<boolean>;
}

export type GenerationFailure =
  | {
      kind: "provider";
      reason: GenerateFailureReason;
      message?: string;
      retryAfterMs?: number;
      retryAfterHuman?: string;
    }
  | { kind: "rejected"; issues: string[] };

const OPENING_ELIGIBLE: readonly LessonTeachingAction[] = ["explore", "demonstrate", "explain"];
const FOLLOW_ON_ELIGIBLE: readonly LessonTeachingAction[] = [
  "independent_check",
  "guided_practice",
  "explore",
];

const OpeningSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("clarify"),
    question: z.string().min(5).max(200),
    options: z.array(z.string().min(1).max(80)).min(2).max(4),
  }),
  z.object({ kind: z.literal("out_of_scope"), reason: z.string().max(200) }),
  z.object({
    kind: z.literal("plan"),
    title: z.string().min(2).max(80),
    subject: SubjectIdSchema,
    learningGoal: z.string().min(10).max(240),
    curiosityQuestion: z.string().min(5).max(240).optional(),
    proposedPrerequisites: z.array(z.string().max(120)).max(5).default([]),
    suspectedMisconceptions: z.array(z.string().max(160)).max(5).default([]),
    opening: z.array(z.unknown()).min(1).max(3),
  }),
]);

export type OpeningResult =
  | { kind: "clarify"; question: string; options: string[] }
  | { kind: "out_of_scope"; reason: string }
  | {
      kind: "plan";
      title: string;
      subject: SubjectId;
      learningGoal: string;
      curiosityQuestion?: string;
      proposedPrerequisites: string[];
      suspectedMisconceptions: string[];
      opening: AcceptedStep[];
    }
  | { kind: "failed"; failure: GenerationFailure };

export interface OpeningRequest {
  topic: string;
  level: number;
  /** Present when the learner has already answered a clarification question. */
  clarification?: string;
  sources: { references: SourceReference[]; packs: ObjectiveSourcePack[] };
  allowedSimulations: string[];
  /** Verified belief statuses for related curriculum concepts, when any exist. */
  learnerEvidence: string[];
  /** Compact context summary of the returning learner's previous activity. */
  priorContext?: CompactLearnerContext;
}

const ACTIVITY_CATALOGUE = `ACTIVITY CATALOGUE. These are the ONLY components that exist. You fill in their
configuration as JSON. You cannot add components, simulations, images, video, markup or code.

Every step is: { "action", "activity": { "id": "x", "type", "title", "instructions", "config" }, "rationale",
  optional "answerCheck", optional "suspectedMisconceptions", optional "idealInteraction", optional "usedSourceIds" }

In "rationale", ALWAYS record a concise decision reason explaining why this activity capability was chosen based on the objective, recent activities, and learner context.

1. type "intro" (actions: explain, demonstrate)
   - Teaching purpose: Conceptual grounding, concise direct instruction, real-world framing or summary.
   - Parameter limits:
     config: { "type": "intro", "headline": string (max 90 chars), "body": string (max 900 chars, plain text), "hookQuestion"?: string (max 400 chars) }
   - Learner actions: Reads text card; acknowledges to proceed.
   - Evidence produced: None (instructional only; zero belief evidence).
   - Prerequisites: None. Works for introducing or framing any maths or science concept.

2. type "predict_and_observe" (actions: explore, demonstrate)
   - Teaching purpose: Testing an idea, eliciting intuition and confronting misconceptions before observation. The learner commits to a prediction before seeing what happens, opening a receptive window for explanation.
   - Parameter limits:
     config: { "type": "predict_and_observe", "prompt": string (max 400 chars),
       "predictionChoices": [ { "id": "p1", "text": string (max 200 chars), "isExpected"?: true, "revealNote"?: string (max 500 chars) } ] (2 to 4 choices, unique ids, exactly one isExpected: true),
       "observationReveal": { "expectedObservation": string (max 500 chars), "explanation": string (max 500 chars) } }
     Keep choice labels neutral so they do not give away the observation beforehand.
   - Learner actions: Evaluates choices, selects one prediction, then reviews the revealed actual observation and explanation.
   - Evidence produced: None (zero belief evidence; soft teaching clue only, never marks an error or establishes a misconception or mastery).
   - Prerequisites: None. Works for any topic in maths or science without requiring a simulation.

3. type "independent_check" (action: independent_check)
   - Teaching purpose: Targeted assessment of a specific objective or concept application. Graded by the server.
   - Parameter limits:
     Multiple choice:
     config: { "type": "independent_check", "prompt": string (max 400 chars), "questionType": "choice",
       "choices": [ { "id": "a", "text": string (max 200 chars) } ] (2 to 5 choices, unique ids and distinct texts),
       "correctAnswer": "<a choice id>", "explanation": string (max 500 chars) }
     Numeric (learner types a number such as -3, 2.5 or 3/4):
     config: { "type": "independent_check", "prompt": string (max 400 chars), "questionType": "number",
       "correctAnswer": "<the number>", "explanation": string (max 500 chars) }
     For numeric questions from arithmetic, ALSO give:
     "answerCheck": { "expression": "<plain arithmetic, e.g. -3 + 5 or (2 - 7) * 3>" } so the server can recompute the key deterministically.
     For multiple choice you MAY give:
     "suspectedMisconceptions": { "<wrong choice id>": "<what a learner who picks it may believe>" } (unverified model suspicion, kept for trace).
   - Learner actions: Selects a choice or enters a numeric answer; submits for immediate server evaluation.
   - Evidence produced: Provisional practice check attempt (unassisted or assisted; counted as practice, never curriculum belief mastery).
   - Prerequisites: The tested concept must have been introduced, demonstrated, or explored earlier in the lesson.

4. type "interactive_manipulation" (action: explore) and type "guided_practice" (action: guided_practice)
   - Teaching purpose: Hands-on parameter manipulation or goal-directed practice in a verified simulation environment.
   - Parameter limits: Requires a supported simulation. AVAILABLE SIMULATIONS FOR THIS TOPIC: {{SIMULATIONS}}.
     If that list is "none", DO NOT use these two types at all.
     When available, guided_practice requires reachable targetCriteria, prompt (max 400 chars), successFeedback (max 500 chars), retryFeedback (max 500 chars).
   - Learner actions: Directly adjusts simulation controls (e.g. partition slider, circuit switch).
   - Evidence produced: None for interactive_manipulation; assisted practice for guided_practice.
   - Prerequisites: Simulation kind must be present in AVAILABLE SIMULATIONS.

5. type "number_line" (actions: explore, guided_practice, independent_check)
   - Teaching purpose: Spatial reasoning about position, ordered magnitude, continuous scale, distance, directed movement (left/right, positive/negative), and change/operations as shifts.
   - Parameter limits:
     config: {
       "type": "number_line",
       "start": <integer starting point, e.g. -3>,
       "min": <integer minimum tick, e.g. -6>,
       "max": <integer maximum tick, e.g. 6>,
       "stepSize": 1,
       "allowedMovement": "both" | "right_only" | "left_only",
       "target": <optional integer target position, e.g. 2>,
       "prompt": "<instructions or context, max 400 chars>",
       "question": "<short question, max 400 chars>",
       "questionType": "number" | "choice",
       "choices": [ { "id": "a", "text": string } ] (optional, 2 to 5 for choice questions),
       "correctAnswer": "<expected number, e.g. '2', or choice id>",
       "explanation": "<short explanation, max 500 chars>"
     }
     Limits: min < max, max - min <= 40, start within [min, max], target within [min, max].
   - Learner actions: Moves left or right in visible unit hops using clicks, touch, or arrow keys; observes hops and landing point; answers where they landed.
   - Evidence produced: Provisional practice attempt when action is independent_check (unassisted or assisted); zero evidence when exploratory. Never curriculum belief mastery.
   - Prerequisites: Objective involves numbers, integers, signs, order, distance, or change (addition/subtraction as movement).

6. type "sorting" (actions: explore, guided_practice, independent_check)
   - Teaching purpose: Classification, property-based grouping, distinguishing category boundaries, and sorting examples vs non-examples.
   - Parameter limits:
     config: {
       "type": "sorting",
       "prompt": "<prompt explaining what to sort, max 400 chars>",
       "instruction"?: "<short instruction>",
       "groups": [ { "id": "g1", "label": string, "description"?: string } ] (2 to 5 groups, unique ids and labels),
       "items": [ { "id": "i1", "text": string, "hint"?: string } ] (2 to 12 items, unique ids and distinct texts),
       "correctMapping": { "<itemId>": "<groupId>" } (every item must map to a valid group),
       "explanation": "<short explanation connecting all groups and items after sorting, max 500 chars>",
       "itemFeedback"?: { "<itemId>": "<optional reconsidering hint, max 500 chars>" }
     }
     Limits: 2 to 5 groups, 2 to 12 items, unique ids, all items mapped to valid groups.
   - Learner actions: Assigns items to groups using click, drag, or keyboard buttons; reconsiders placement; submits for server feedback.
   - Evidence produced: Provisional practice attempt when action is independent_check (unassisted or assisted); zero evidence when exploratory. Never curriculum belief mastery.
   - Prerequisites: Objective involves categorical distinctions, states of matter, properties of materials, classification, or partitioning concepts.

SELECTION PRINCIPLES (Capability-Based Matching):
- Match components based on teaching capabilities, NOT hardcoded topic-to-widget assignments:
  * Number lines support position, distance, sign, and directional change/translation.
  * Sorting supports classification, grouping by properties, and category boundaries.
  * Predictions support testing an idea, confronting intuition, and hypothesis formation before observation.
  * Intro cards support direct conceptual grounding, framing, and concise explanations.
- Selection must consider: current objective, learner response, recent activities, and requested help.
- Do not repeat an equivalent explanation or question immediately after "Show me another way." Re-wording alone does not address the request. Switch to a DIFFERENT pedagogical representation (e.g. number line for position/change, sorting for classification, prediction puzzle for testing an idea, or a new concrete metaphor).
- Prior Learner Context:
  * When PRIOR LEARNER CONTEXT shows a returning learner who previously asked a question (e.g. "Why do we cross zero?") or requested "Show me another way":
    Do NOT repeat generic orientation or introductory explanations. Direct the opening immediately to resolve their question using an intuitive representation, or open with a fresh application question that builds on their prior exploration.
  * When PRIOR LEARNER CONTEXT indicates a new learner with no history:
    Start with standard orientation, concept grounding, or initial exploration.
- Keep choices strictly within the server's ELIGIBLE_ACTIONS.
- If the ideal interaction is not in this catalogue (e.g. molecular particle simulator, physical lab), choose a useful supported alternative and specify what was missing in "idealInteraction". Never promise an interaction the component does not have.
- Always record a short decision reason in "rationale" explaining why this activity capability was selected based on the objective and learner context.
- Plain text only. Never cite or name books, websites, pages, studies or authors, and never write a URL.
  If sources are supplied below, base the content on them and list the ids you used in "usedSourceIds".
- Explanations must be factually correct school-level maths or science for the given class.
- Feedback and explanations say "not yet", never "wrong" or "failed". No ranking, timers or streaks.
- Do not say the learner has mastered anything. You cannot change grading or progress.
- Keep each step short. One idea per step.`;

function describeSources(sources: OpeningRequest["sources"]): string {
  if (sources.packs.length === 0) {
    return "APPROVED SOURCES: none are available for this topic. Teach from your own knowledge. Do not invent sources.";
  }
  const blocks = sources.packs.map((pack, i) => {
    const id = sources.references[i]?.id ?? `source-pack:${pack.objectiveId}`;
    return `SOURCE id="${id}" title="${pack.title}"
Core ideas: ${pack.coreConcepts.join(" | ")}
Prerequisites: ${pack.prerequisites.join(" | ")}
Known misconceptions: ${pack.cataloguedMisconceptions.map((m) => `${m.name}: ${m.description}`).join(" | ")}
Grounded examples: ${pack.groundedMetaphors.join(" | ")}`;
  });
  return `APPROVED SOURCES (use these; list the ids you used in "usedSourceIds"):\n${blocks.join("\n\n")}`;
}

function catalogueFor(allowedSimulations: readonly string[]): string {
  return ACTIVITY_CATALOGUE.replace(
    "{{SIMULATIONS}}",
    allowedSimulations.length > 0 ? allowedSimulations.join(", ") : "none",
  );
}

const SYSTEM_PROMPT =
  "You plan short, adaptive lessons for Indian school students in Classes 6 to 8, in maths and science only. " +
  "You answer with a single JSON object and nothing else. You only configure the activity components you are given.";

function openingPrompt(req: OpeningRequest, correction?: string[]): string {
  return `A learner in Class ${req.level} wants to learn about: "${req.topic}"${
    req.clarification
      ? `\nThe learner has clarified: "${req.clarification}". Do not ask another question.`
      : ""
  }

Decide ONE of:
(a) { "kind": "clarify", "question": string, "options": [2 to 4 short choices] }
    ONLY if the request could mean clearly different topics and you cannot pick one sensibly for Class ${req.level}.
    A normal topic name such as "photosynthesis" is NOT ambiguous. Ask at most this once.
(b) { "kind": "out_of_scope", "reason": string } if this is not school maths or science, or is unsafe for a child.
(c) { "kind": "plan", "title": string, "subject": "maths" | "science", "learningGoal": string (one sentence, one goal
    small enough for 10 minutes), "proposedPrerequisites": string[] (your proposal, at most 5),
    "suspectedMisconceptions": string[] (common ones you expect, at most 5), "opening": [steps] }

For (c), "opening" is a SHORT sequence of 1 to 3 steps, not a whole lesson. Later steps are chosen one at a time
from the learner's answers, so do not plan them now.
- Option 1 (recommended for concrete experiment-style loops: predict -> observe -> explain -> try a new case):
  a SINGLE step with action "explore" and type "predict_and_observe" presenting a concrete phenomenon or puzzle,
  2 to 4 meaningful prediction choices, and a short observation reveal the learner can immediately connect to their prediction.
  Because there is only 1 opening step, the next step adapts right away to the option they chose.
- Option 2 (2 or 3 steps): Step 1 action must be one of: explain, demonstrate, explore; a middle step, if any, must be
  action "explore"; and the LAST step must be action "independent_check".

LEARNER EVIDENCE (verified by the system): ${
    req.learnerEvidence.length > 0 ? req.learnerEvidence.join("; ") : "none for this topic"
  }

${formatLearnerContextForPrompt(req.priorContext)}

${describeSources(req.sources)}

${catalogueFor(req.allowedSimulations)}${correctionBlock(correction)}`;
}

function correctionBlock(issues?: string[]): string {
  return issues && issues.length > 0
    ? `\n\nYOUR PREVIOUS ANSWER WAS REJECTED BY THE SERVER. Fix every problem and answer again:\n- ${issues.join("\n- ")}`
    : "";
}

function describeHistory(state: OpenTopicState): string {
  if (state.steps.length === 0) return "none";
  return state.steps
    .map((s) => {
      const config = s.activity.config;
      const pred = summarizePredictionStep(s);
      if (pred) {
        const alignment = pred.matchedExpected
          ? "aligned with observation"
          : "differed from observation";
        return (
          `${s.seq}. [${s.action}] ${s.activity.title}.` +
          ` Prediction prompt: "${pred.prompt}"` +
          ` -> learner predicted "${pred.selectedChoiceText ?? pred.selectedChoiceId}" (${alignment}; teaching clue only, not a misconception or mastery evidence).` +
          ` Observation shown: "${pred.observationShown}"` +
          ` Explanation shown: "${pred.explanationShown}"`
        );
      }
      const question = config.type === "independent_check" ? ` Question: "${config.prompt}"` : "";
      let result = "";
      if (s.outcome && s.outcome.isCorrect !== undefined) {
        result = s.outcome.isCorrect
          ? ` -> answered correctly (${s.assistanceLevel === 0 ? "unassisted" : "after support"})`
          : ` -> not yet correct; learner chose "${s.outcome.submittedAnswer}"${
              s.outcome.suspectedMisconception
                ? `; you suspected: ${s.outcome.suspectedMisconception}`
                : ""
            }`;
      }
      return `${s.seq}. [${s.action}${s.role === "diagnostic" ? ", diagnostic probe" : ""}] ${s.activity.title}.${question}${result}`;
    })
    .join("\n");
}

function describeLastPredictionClue(state: OpenTopicState): string {
  const last = currentOpenStep(state);
  const pred = last ? summarizePredictionStep(last) : null;
  if (!pred) return "";
  return `
LAST PREDICTION CLUE (treat as a clue for teaching only; a single prediction never establishes a misconception or changes mastery)
Current learning goal: ${state.learningGoal}
Prediction prompt: "${pred.prompt}"
Selected option text: "${pred.selectedChoiceText ?? pred.selectedChoiceId}"
Other options: ${pred.otherChoiceTexts.map((t) => `"${t}"`).join(" | ") || "none"}
Observation already shown: "${pred.observationShown}"
Short explanation already shown: "${pred.explanationShown}"
`;
}

function describeAnotherWayRequest(state: OpenTopicState): string {
  const ctx = summarizeAnotherWayContext(state);
  if (!ctx) return "";
  const seenBlock =
    ctx.explanationsSeen.length > 0
      ? ctx.explanationsSeen.map((e, i) => `  ${i + 1}. "${e}"`).join("\n")
      : "  (none shown yet)";
  return `
LEARNER FOLLOW-UP CHOICE AFTER MISSED QUESTION
Current learning goal: ${state.learningGoal}
Learner choice: "${ctx.learnerChoiceLabel}"
Missed question: "${ctx.questionPrompt}"
Learner's missed answer: "${ctx.submittedAnswerText}"
Explanation already seen:
${seenBlock}
`;
}

function stepPrompt(
  state: OpenTopicState,
  decision: Extract<OpenPolicyDecision, { kind: "generate" }>,
  sources: OpeningRequest["sources"],
  allowedSimulations: readonly string[],
  correction?: string[],
): string {
  const predictionClue = describeLastPredictionClue(state);
  const anotherWay = describeAnotherWayRequest(state);
  return `Lesson topic: "${state.title}" (learner's words: "${state.topicText}"), Class ${state.level}, ${state.subject}.
Learning goal: ${state.learningGoal}
Your earlier proposals (not verified): prerequisites: ${state.modelProposed.prerequisites.join("; ") || "none"}.
Suspected misconceptions: ${state.modelProposed.misconceptions.join("; ") || "none"}.

WHAT HAS HAPPENED SO FAR
${describeHistory(state)}
${predictionClue}${anotherWay}
SERVER DECISION (you must stay inside it)
ELIGIBLE_ACTIONS: ${decision.eligibleActions.join(", ")}
RECOMMENDED_ACTION: ${decision.recommendedAction}
WHY: ${decision.policyRationale}
${
  decision.isDiagnostic
    ? "This step is a DIAGNOSTIC PROBE: one short multiple-choice question with exactly 2 choices that tells a slip apart from a real gap in the idea just tested. It is not scored as practice."
    : ""
}
Choose exactly ONE next step. Its "action" must be one of ELIGIBLE_ACTIONS. Respond to what the learner just did:
${
  anotherWay
    ? "- The learner missed the question and asked to see the idea another way.\n" +
      "- Teach the same learning goal with a DIFFERENT representation or concrete example using a supported component (do NOT repeat the explanation already seen).\n" +
      "- Avoid repeating an equivalent explanation or question; re-wording alone does not address the request. Switch representation (e.g. number line for position/change, sorting for classification, prediction puzzle for testing an idea, or a new concrete metaphor).\n" +
      "- In 'rationale', record a short decision reason explaining why this representation was chosen.\n" +
      "- Keep it short and concrete; a fresh question will follow next."
    : predictionClue
      ? "- Respond to the MEANING of the learner's selected prediction and build on the observation already shown (do not repeat it verbatim).\n" +
        '- If the learner\'s prediction differed from the observation, offer a concrete comparison (action "explore" with predict_and_observe) or short explanation (action "explain"/"demonstrate") that helps them test their idea.\n' +
        '- If the learner\'s prediction aligned with the observation, offer a NEW CASE (action "independent_check" or a fresh predict_and_observe) where they can apply that reasoning.\n' +
        "- Never treat a single prediction as a confirmed misconception or mastery evidence."
      : "after a missed answer, teach the idea a different way rather than repeating; after a correct answer, ask a\nquestion that is different from every earlier question and a little harder. Never repeat an earlier question."
}

Answer with one JSON object: the step itself (see catalogue), not a list. Include 'rationale' with a concise decision reason for why this activity was selected.

${describeSources(sources)}

${catalogueFor(allowedSimulations)}${correctionBlock(correction)}`;
}

export function isTextSubstantiallyRepeated(
  newText: string,
  seenTexts: readonly string[],
): boolean {
  const normNew = newText
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .trim();
  const newWords = new Set(normNew.split(/\s+/).filter((w) => w.length > 3));
  if (newWords.size === 0) return false;

  for (const seen of seenTexts) {
    const normSeen = seen
      .toLowerCase()
      .replace(/[^\w\s]/g, "")
      .trim();
    if (normNew === normSeen || normSeen.includes(normNew) || normNew.includes(normSeen)) {
      return true;
    }
    const seenWords = new Set(normSeen.split(/\s+/).filter((w) => w.length > 3));
    let common = 0;
    for (const w of newWords) {
      if (seenWords.has(w)) common++;
    }
    const overlap = common / Math.min(newWords.size, seenWords.size);
    if (overlap >= 0.75) return true;
  }
  return false;
}

export class OpenTopicEngine {
  constructor(
    private readonly generator: TextGenerator,
    private readonly timeoutMs: number = 20000,
  ) {}

  get provider(): { provider: string; model: string } {
    return { provider: this.generator.providerName, model: this.generator.model };
  }

  get textGenerator(): TextGenerator {
    return this.generator;
  }

  async isTopicFlagged(topic: string): Promise<boolean> {
    return this.generator.isFlagged ? this.generator.isFlagged(topic) : false;
  }

  async planOpening(req: OpeningRequest): Promise<OpeningResult> {
    const suppliedSourceIds = req.sources.references.map((r) => r.id);
    let correction: string[] | undefined;

    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await this.generator.generate({
        purpose: "lesson_open",
        system: SYSTEM_PROMPT,
        input: openingPrompt(req, correction),
        schema: OpeningSchema,
        maxOutputTokens: 2200,
        timeoutMs: this.timeoutMs * 2,
      });
      if (!result.ok) {
        return {
          kind: "failed",
          failure: {
            kind: "provider",
            reason: result.reason,
            message: result.message,
            retryAfterMs: result.retryAfterMs,
            retryAfterHuman: result.retryAfterHuman,
          },
        };
      }

      const value = result.value;
      if (value.kind === "clarify") {
        if (req.clarification) {
          correction = ['CLARIFICATION_ALREADY_GIVEN: answer with kind "plan" or "out_of_scope"'];
          continue;
        }
        return { kind: "clarify", question: value.question, options: value.options };
      }
      if (value.kind === "out_of_scope") return { kind: "out_of_scope", reason: value.reason };

      const issues: string[] = [];
      const opening: AcceptedStep[] = [];
      value.opening.forEach((raw, index) => {
        const checked = validateGeneratedStep(raw, {
          eligibleActions: index === 0 ? OPENING_ELIGIBLE : FOLLOW_ON_ELIGIBLE,
          allowedSimulations: req.allowedSimulations,
          suppliedSourceIds,
        });
        if (checked.ok) opening.push(checked.step);
        else issues.push(...checked.issues.map((i) => `opening[${index}]: ${i}`));
      });
      if (
        issues.length === 0 &&
        opening.at(-1)?.action !== "independent_check" &&
        opening.length > 1
      ) {
        issues.push("opening: the last step must be action independent_check");
      }
      if (issues.length === 0) {
        return {
          kind: "plan",
          title: value.title,
          subject: value.subject,
          learningGoal: value.learningGoal,
          curiosityQuestion: value.curiosityQuestion,
          proposedPrerequisites: value.proposedPrerequisites,
          suspectedMisconceptions: value.suspectedMisconceptions,
          opening,
        };
      }
      correction = issues;
    }
    return { kind: "failed", failure: { kind: "rejected", issues: correction ?? [] } };
  }

  async nextStep(
    state: OpenTopicState,
    decision: Extract<OpenPolicyDecision, { kind: "generate" }>,
    sources: OpeningRequest["sources"],
    allowedSimulations: readonly string[],
  ): Promise<{ ok: true; step: AcceptedStep } | { ok: false; failure: GenerationFailure }> {
    const ctx: ValidationContext = {
      eligibleActions: decision.eligibleActions,
      allowedSimulations,
      suppliedSourceIds: sources.references.map((r) => r.id),
    };
    const earlierPrompts = new Set(
      state.steps.flatMap((s) => {
        const c = s.activity.config;
        if (c.type === "independent_check" || c.type === "predict_and_observe") {
          return [c.prompt.trim().toLowerCase()];
        }
        if (c.type === "number_line") {
          return [(c.question || c.prompt).trim().toLowerCase()];
        }
        if (c.type === "sorting") {
          return [c.prompt.trim().toLowerCase()];
        }
        return [];
      }),
    );
    let correction: string[] | undefined;

    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await this.generator.generate({
        purpose: "lesson_step",
        system: SYSTEM_PROMPT,
        input: stepPrompt(state, decision, sources, allowedSimulations, correction),
        schema: GeneratedStepSchema,
        maxOutputTokens: 1200,
        timeoutMs: this.timeoutMs,
      });
      if (!result.ok) {
        return {
          ok: false,
          failure: {
            kind: "provider",
            reason: result.reason,
            message: result.message,
            retryAfterMs: result.retryAfterMs,
            retryAfterHuman: result.retryAfterHuman,
          },
        };
      }

      const checked = validateGeneratedStep(result.value, ctx);
      if (checked.ok) {
        const config = checked.step.activity.config;
        const currentPrompt =
          config.type === "independent_check" || config.type === "predict_and_observe"
            ? config.prompt.trim().toLowerCase()
            : config.type === "number_line"
              ? (config.question || config.prompt).trim().toLowerCase()
              : config.type === "sorting"
                ? config.prompt.trim().toLowerCase()
                : "";
        const repeated = currentPrompt !== "" && earlierPrompts.has(currentPrompt);
        const anotherWay = summarizeAnotherWayContext(state);
        const repeatedExplanation = Boolean(
          anotherWay &&
          anotherWay.learnerChoiceLabel === "Show me another way" &&
          config.type === "intro" &&
          isTextSubstantiallyRepeated(
            `${config.headline} ${config.body}`,
            anotherWay.explanationsSeen,
          ),
        );
        const probeShape =
          !decision.isDiagnostic ||
          (config.type === "independent_check" &&
            config.questionType === "choice" &&
            config.choices?.length === 2);
        if (!repeated && !repeatedExplanation && probeShape) {
          return { ok: true, step: checked.step };
        }
        correction = [
          ...(repeated
            ? ["QUESTION_REPEATED: ask a question not used earlier in this lesson"]
            : []),
          ...(repeatedExplanation
            ? [
                "EXPLANATION_REPEATED: the learner requested another way; teach with a different representation or concrete example, do not repeat an earlier explanation",
              ]
            : []),
          ...(probeShape
            ? []
            : ["PROBE_SHAPE: a diagnostic probe is multiple choice with exactly 2 choices"]),
        ];
      } else {
        correction = checked.issues;
      }
    }
    return { ok: false, failure: { kind: "rejected", issues: correction ?? [] } };
  }
}
