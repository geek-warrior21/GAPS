"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  LessonSessionResponse,
  LessonRespondResponse,
  LessonAskResponse,
  LessonPlan,
  LessonActivity,
} from "@gaps/contracts";
import { LessonActivityRenderer } from "./LessonActivityRenderer";
import messages from "@/messages/en.json";
import { Mascot } from "@/components/ui/Mascot";
import { SparkIcon } from "@/components/ui/SparksStar";

function LessonBackIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function LessonCloseIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function LessonCheckIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

interface LessonPlayerProps {
  initialData: LessonSessionResponse;
  isPreview?: boolean;
  /** Base path of the lesson endpoints. The developer preview supplies its own. */
  endpointBase?: string;
  /** Where "back" and "finish" lead. */
  exitHref?: string;
  /** Called after each stored response, e.g. to refresh a developer trace. */
  onProgress?: () => void;
}

function evaluatePreviewActivityResponse(
  lesson: LessonPlan,
  sessionData: LessonSessionResponse,
  currentActivity: LessonActivity,
  response: unknown,
): LessonRespondResponse {
  const currentIdx = sessionData.currentActivityIndex;

  if (sessionData.activeBranch) {
    const parentActivity = lesson.activities.find(
      (a) => a.id === sessionData.activeBranch?.parentActivityId,
    );
    const remediation = parentActivity?.remediation;

    if (sessionData.activeBranch.stage === "remediation_activity") {
      return {
        activityId: currentActivity.id,
        accepted: true,
        feedback: "Remediation exploration completed!",
        activeBranch: { ...sessionData.activeBranch, stage: "followup_check" },
        activeActivity: remediation?.followUpCheck,
        nextActivityIndex: currentIdx,
        isCompleted: false,
        sparksAwarded: 0,
      };
    }

    if (sessionData.activeBranch.stage === "followup_check") {
      const cfg = currentActivity.config as {
        correctAnswer: string;
        choices?: Array<{ id: string }>;
      };
      const answer =
        typeof response === "object" && response !== null && "choiceId" in response
          ? (response as { choiceId: string }).choiceId
          : String(response);
      const isCorrect = answer === cfg.correctAnswer;

      if (isCorrect) {
        const nextIdx = currentIdx + 1 >= lesson.activities.length ? currentIdx : currentIdx + 1;
        const isFinal = currentIdx + 1 >= lesson.activities.length;
        return {
          activityId: currentActivity.id,
          accepted: true,
          isCorrect: true,
          feedback: "Correct! Advancing to main practice.",
          activeBranch: null,
          activeActivity: lesson.activities[nextIdx],
          nextActivityIndex: nextIdx,
          isCompleted: isFinal,
          sparksAwarded: 0,
        };
      }

      return {
        activityId: currentActivity.id,
        accepted: true,
        isCorrect: false,
        feedback: "Let's review the key idea together.",
        activeBranch: { ...sessionData.activeBranch, stage: "stopping_point" },
        activeActivity: remediation?.stoppingPoint,
        nextActivityIndex: currentIdx,
        isCompleted: false,
        sparksAwarded: 0,
      };
    }

    if (sessionData.activeBranch.stage === "stopping_point") {
      const nextIdx = currentIdx + 1 >= lesson.activities.length ? currentIdx : currentIdx + 1;
      const isFinal = currentIdx + 1 >= lesson.activities.length;
      return {
        activityId: currentActivity.id,
        accepted: true,
        feedback: "Continuing lesson with scaffolded support.",
        activeBranch: null,
        activeActivity: lesson.activities[nextIdx],
        nextActivityIndex: nextIdx,
        isCompleted: isFinal,
        sparksAwarded: 0,
      };
    }
  }

  // Linear activities
  if (currentActivity.type === "predict_and_observe") {
    const cfg = currentActivity.config as {
      predictionChoices: Array<{ id: string; isExpected?: boolean }>;
    };
    const choiceId =
      typeof response === "object" && response !== null && "choiceId" in response
        ? (response as { choiceId: string }).choiceId
        : String(response);
    const selected = cfg.predictionChoices.find((c) => c.id === choiceId);
    const isCorrect = Boolean(selected?.isExpected);

    if (!isCorrect && currentActivity.remediation) {
      return {
        activityId: currentActivity.id,
        accepted: true,
        isCorrect: false,
        feedback: currentActivity.remediation.targetedExplanation,
        activeBranch: {
          parentActivityId: currentActivity.id,
          stage: "remediation_activity",
          attemptsCount: 1,
        },
        activeActivity: currentActivity.remediation.remediationActivity,
        nextActivityIndex: currentIdx,
        isCompleted: false,
        sparksAwarded: 0,
      };
    }
  }

  const nextIdx = currentIdx + 1 >= lesson.activities.length ? currentIdx : currentIdx + 1;
  const isFinal = currentIdx + 1 >= lesson.activities.length;

  return {
    activityId: currentActivity.id,
    accepted: true,
    isCorrect: true,
    nextActivityIndex: nextIdx,
    activeBranch: null,
    activeActivity: lesson.activities[nextIdx],
    isCompleted: isFinal,
    sparksAwarded: isFinal ? 15 : 0,
  };
}

export function LessonPlayer({
  initialData,
  isPreview = false,
  endpointBase = "/api/v1/lessons",
  exitHref = "/worlds",
  onProgress,
}: LessonPlayerProps) {
  const router = useRouter();
  const [sessionData, setSessionData] = useState<LessonSessionResponse>(initialData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // A server-graded check keeps its result on screen until the learner continues.
  const [pendingResult, setPendingResult] = useState<LessonRespondResponse | null>(null);

  // Contextual "Ask a question" flow state
  const [questionInput, setQuestionInput] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const lastQuestionRef = useRef<string>("");

  const { lesson, currentActivityIndex, isCompleted } = sessionData;
  const isAbandoned = sessionData.session.status === "abandoned";
  const adaptive = sessionData.adaptive;
  const contentStatus = sessionData.contentStatus;
  // A model-generated lesson: labelled as a preview, and practice only.
  const isGeneratedPreview = contentStatus?.generatedPreview === true;
  const isPracticeOnly = contentStatus?.practiceOnly === true;
  const isAwaitingNextStep = adaptive?.awaitingNextStep === true && !isCompleted && !isAbandoned;

  // Asks the server again for a next step that could not be prepared earlier.
  const handleRetryNextStep = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`${endpointBase}/${lesson.lessonId}/start`, { method: "POST" });
      if (!res.ok) throw new Error(messages.openTopic.genericError);
      setSessionData((await res.json()) as LessonSessionResponse);
      onProgress?.();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : messages.openTopic.genericError);
    } finally {
      setIsSubmitting(false);
    }
  };
  // Never render the last step as live when a session is abandoned or completed (R9).
  const currentActivity =
    isCompleted || isAbandoned
      ? undefined
      : adaptive
        ? sessionData.activeActivity
        : (sessionData.activeActivity ?? lesson.activities[currentActivityIndex]);
  const activeMissChoice =
    currentActivity && adaptive?.pendingMissChoice?.activityId === currentActivity.id
      ? adaptive.pendingMissChoice
      : null;
  const currentStepQAs = sessionData.qa?.filter((q) => q.activityId === currentActivity?.id) ?? [];
  const isFinalActivity = adaptive
    ? adaptive.isClosingStep
    : currentActivityIndex + 1 >= lesson.activities.length && !sessionData.activeBranch;

  const currentCfg = currentActivity?.config as Record<string, unknown> | undefined;
  const curiosityQuestion =
    (lesson as { curiosityQuestion?: string }).curiosityQuestion ||
    (currentCfg?.hookQuestion as string | undefined) ||
    (currentActivity?.type === "predict_and_observe" ? (currentCfg?.prompt as string) : null) ||
    (currentActivity?.type === "sorting" ? (currentCfg?.prompt as string) : null) ||
    (currentActivity?.type === "number_line"
      ? ((currentCfg?.question || currentCfg?.prompt) as string)
      : null) ||
    null;

  const learningGoal =
    (lesson as { learningGoal?: string }).learningGoal ||
    lesson.learningObjectives?.[0] ||
    lesson.description;

  const applyResult = (
    answered: LessonActivity,
    result: LessonRespondResponse,
    markCompleted = true,
  ) => {
    setSessionData((prev) => {
      const next = result.activeActivity;
      const activities =
        prev.adaptive && next && !prev.lesson.activities.some((a) => a.id === next.id)
          ? [...prev.lesson.activities, next]
          : prev.lesson.activities;
      return {
        ...prev,
        lesson: { ...prev.lesson, activities },
        adaptive: result.adaptive ?? prev.adaptive,
        currentActivityIndex: result.nextActivityIndex,
        activeActivity: result.activeActivity,
        activeBranch: result.activeBranch,
        completedActivities:
          !markCompleted || prev.completedActivities.includes(answered.id)
            ? prev.completedActivities
            : [...prev.completedActivities, answered.id],
        isCompleted: result.isCompleted,
        sparksAwarded: (prev.sparksAwarded ?? 0) + result.sparksAwarded,
      };
    });
  };

  const handleContinue = () => {
    if (!currentActivity || !pendingResult) return;
    const result = pendingResult;
    setPendingResult(null);
    applyResult(currentActivity, result);
  };

  const handleMissChoice = async (choice: "try_again" | "another_way") => {
    if (!currentActivity || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`${endpointBase}/${lesson.lessonId}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityId: currentActivity.id,
          response: { missChoice: choice },
        }),
      });

      if (!res.ok) {
        const errorJson = await res.json().catch(() => ({}));
        throw new Error(
          errorJson.error?.message || "Could not save your choice. Please try again.",
        );
      }

      const result: LessonRespondResponse = await res.json();
      onProgress?.();
      const stayedOnSameQuestion = result.activeActivity?.id === currentActivity.id;
      applyResult(currentActivity, result, !stayedOnSameQuestion);
      if (stayedOnSameQuestion) {
        setRetryNonce((n) => n + 1);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "That didn't go through. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleAskQuestion = async (textToAsk: string) => {
    if (!currentActivity || !textToAsk.trim() || isAsking) return;
    setIsAsking(true);
    setAskError(null);
    lastQuestionRef.current = textToAsk.trim();

    try {
      const res = await fetch(`${endpointBase}/${lesson.lessonId}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityId: currentActivity.id,
          question: textToAsk.trim(),
          clientMessageId: crypto.randomUUID(),
        }),
      });

      if (!res.ok) {
        const errorJson = await res.json().catch(() => ({}));
        throw new Error(
          errorJson.error?.message ||
            "We could not get an answer just now. Please try asking again.",
        );
      }

      const result: LessonAskResponse = await res.json();
      setSessionData((prev) => ({
        ...prev,
        qa: result.qa,
        assistanceStatus: result.assistanceStatus ?? prev.assistanceStatus,
        adaptive: result.adaptive ?? prev.adaptive,
      }));
      setQuestionInput("");
      onProgress?.();
    } catch (err) {
      setAskError(
        err instanceof Error
          ? err.message
          : "We could not get an answer just now. Please try asking again.",
      );
    } finally {
      setIsAsking(false);
    }
  };

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleAskQuestion(questionInput);
  };

  const handleRetryAsk = () => {
    if (lastQuestionRef.current) {
      void handleAskQuestion(lastQuestionRef.current);
    }
  };

  const handleRespond = async (response: unknown) => {
    if (!currentActivity || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      let result: LessonRespondResponse;

      if (isPreview) {
        // Deterministic in-memory preview evaluation (no database writes, fully isolated)
        result = evaluatePreviewActivityResponse(lesson, sessionData, currentActivity, response);
      } else {
        const requestPayload =
          isGeneratedPreview &&
          (currentActivity.config.type === "independent_check" ||
            currentActivity.config.type === "number_line" ||
            currentActivity.config.type === "sorting") &&
          typeof response === "object" &&
          response !== null
            ? { ...(response as Record<string, unknown>), deferMissAction: true }
            : response;
        const res = await fetch(`${endpointBase}/${lesson.lessonId}/respond`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activityId: currentActivity.id,
            response: requestPayload,
          }),
        });

        if (!res.ok) {
          const errorJson = await res.json().catch(() => ({}));
          const errCode = errorJson.error?.code;
          if (res.status === 409 && errCode === "SESSION_ABANDONED") {
            setSessionData((prev) => ({
              ...prev,
              session: { ...prev.session, status: "abandoned" },
              activeActivity: undefined,
            }));
            return;
          }
          if (res.status === 409 && errCode === "SESSION_COMPLETED") {
            setSessionData((prev) => ({
              ...prev,
              session: { ...prev.session, status: "completed" },
              isCompleted: true,
              activeActivity: undefined,
            }));
            return;
          }
          throw new Error(
            errorJson.error?.message || "Could not save that step. Please try again.",
          );
        }

        result = await res.json();
        onProgress?.();
      }

      if (result.isSavedAndExited) {
        router.push(exitHref);
        return;
      }

      // First miss on a generated practice check: show persisted two-choice screen
      // ("Let me try again" vs "Show me another way") without calling the planner yet.
      if (result.adaptive?.pendingMissChoice?.activityId === currentActivity.id) {
        applyResult(currentActivity, result, false);
        return;
      }

      const isServerGradedCheck =
        (currentActivity.config.type === "independent_check" &&
          currentActivity.config.serverGraded === true) ||
        (currentActivity.config.type === "number_line" &&
          currentActivity.config.serverGraded !== false) ||
        (currentActivity.config.type === "sorting" &&
          currentActivity.config.serverGraded !== false);

      if (isServerGradedCheck && !isPreview) {
        // Show the server's verdict first; the next activity follows on Continue.
        setPendingResult(result);
      } else {
        applyResult(currentActivity, result);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "That didn't go through. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-ground paper flex flex-col">
      {/* Top Navigation & Status Bar */}
      <header className="bg-surface border-b border-line px-4 sm:px-8 py-4 sticky top-0 z-20">
        {isGeneratedPreview && (
          <div
            data-testid="generated-preview-banner"
            className="max-w-4xl mx-auto mb-3 px-3 py-2 rounded-[var(--radius-sm)] border border-primary-light bg-primary-soft text-ink font-body text-[13px] font-semibold flex flex-wrap items-center gap-x-2 gap-y-1"
          >
            <span className="px-2.5 py-0.5 rounded-full bg-primary text-white font-body font-bold text-[12px]">
              {messages.openTopic.previewBadge}
            </span>
            <span className="font-medium">{messages.openTopic.previewNote}</span>
            <span className="font-medium text-muted" data-testid="generated-preview-sources">
              {contentStatus && contentStatus.sources.length > 0
                ? `${messages.openTopic.previewSources} ${contentStatus.sources.map((src) => src.title).join("; ")}`
                : messages.openTopic.previewNoSources}
            </span>
          </div>
        )}
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 sm:gap-4">
            <Link
              href={exitHref}
              className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border-2 border-line bg-surface hover:bg-surface-2 text-ink font-body text-[14px] font-bold transition-colors flex items-center gap-1.5"
            >
              <LessonBackIcon />
              <span>Back to Worlds</span>
            </Link>

            <div>
              <div className="flex items-center gap-2">
                <span className="font-body text-[13px] font-semibold text-primary">
                  {lesson.subject === "maths" ? "Maths" : "Science"} · Class {lesson.level}
                </span>
              </div>
              <h1 className="font-display text-[20px] sm:text-[24px] font-bold text-ink leading-[1.2]">
                {lesson.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {sessionData.activeBranch ? (
              <div className="flex items-center gap-1.5 px-3 py-1 bg-feedback-bg text-orange-ink border border-feedback-line rounded-full font-body text-[13px] font-bold">
                <span>Extra support</span>
              </div>
            ) : isPracticeOnly ? null : (
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-honey-soft text-honey-ink border border-honey-lip rounded-full font-body text-[13px] font-bold">
                <SparkIcon size={14} />
                <span>+15 Sparks</span>
              </div>
            )}
          </div>
        </div>

        {/* Step Progress Bar */}
        <div className="max-w-4xl mx-auto mt-4 pt-3 border-t border-line flex flex-col gap-2">
          <div className="flex items-center justify-between font-body text-[13px] font-bold text-muted tabular-nums">
            {adaptive ? (
              <span data-testid="adaptive-step-label">Step {adaptive.stepNumber}</span>
            ) : (
              <span>
                Activity {Math.min(currentActivityIndex + 1, lesson.activities.length)} of{" "}
                {lesson.activities.length}
              </span>
            )}
            {sessionData.activeBranch ? (
              <span className="px-2.5 py-0.5 rounded-full bg-feedback-bg text-orange-ink border border-feedback-line font-bold text-[12px]">
                Extra step: {sessionData.activeBranch.stage.replace("_", " ")}
              </span>
            ) : (
              <span>
                {isCompleted ? "Completed" : isAbandoned ? "Ended" : currentActivity?.title}
              </span>
            )}
          </div>

          <div className="grid grid-flow-col auto-cols-fr gap-2">
            {lesson.activities.map((act, index) => {
              const isDone = sessionData.completedActivities.includes(act.id);
              const isCurrent = index === currentActivityIndex && !isCompleted;

              let barClass = "bg-line";
              if (isDone) barClass = "bg-primary";
              else if (isCurrent) barClass = "bg-honey animate-pulse motion-reduce:animate-none";

              return (
                <div
                  key={act.id}
                  className={`h-2 rounded-full transition-all motion-reduce:transition-none ${barClass}`}
                  title={act.title}
                />
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 sm:py-8 space-y-6">
        {errorMessage && (
          <div className="p-4 bg-feedback-bg border border-feedback-line text-orange-ink rounded-[var(--radius-md)] font-body text-[14px] font-semibold flex items-center justify-between gap-3">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-orange-ink hover:text-ink cursor-pointer ui-focus-ring"
            >
              <LessonCloseIcon />
            </button>
          </div>
        )}

        {/* Mission Goal & Curiosity Question Header Card */}
        {!isCompleted && !isAbandoned && (
          <div
            data-testid="mission-card"
            className="p-5 bg-surface rounded-[var(--radius-lg)] border border-line shadow-[0_2px_0_var(--line)] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-body text-[14px] font-bold text-primary">Lesson goal</span>
              <span
                data-testid="session-pace-note"
                className="font-body text-[13px] font-semibold text-muted bg-surface-2 px-3 py-1 rounded-full border border-line"
              >
                About 3 to 5 minutes · No rush
              </span>
            </div>
            <p
              className="font-body text-[15px] font-semibold text-ink leading-[1.45]"
              data-testid="mission-goal"
            >
              {learningGoal}
            </p>
            {curiosityQuestion && (
              <div className="pt-2.5 border-t border-line flex items-start gap-2 font-body text-[14px]">
                <span className="text-orange-ink font-bold shrink-0">Question to explore:</span>
                <span className="font-semibold text-ink" data-testid="curiosity-question">
                  {curiosityQuestion}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Adaptive Extra Support Indicator */}
        {sessionData.activeBranch && (
          <div className="p-4 bg-feedback-bg border border-feedback-line rounded-[var(--radius-md)] flex flex-wrap items-center justify-between gap-2 text-orange-ink animate-fade-in motion-reduce:animate-none">
            <span className="font-body text-[14px] font-semibold">
              Let&apos;s take a closer look together with a quick activity and a fresh try.
            </span>
            <span className="font-body text-[13px] font-bold bg-surface border border-feedback-line px-2.5 py-1 rounded-full">
              Step: {sessionData.activeBranch.stage.replace("_", " ")}
            </span>
          </div>
        )}

        {/* Ended / Abandoned Session Recovery Screen (R9) */}
        {isAbandoned ? (
          <div
            data-testid="lesson-ended"
            className="p-8 sm:p-10 bg-surface rounded-[var(--radius-lg)] border border-line shadow-[0_3px_0_var(--line)] text-center space-y-5 animate-fade-in motion-reduce:animate-none"
          >
            <h2 className="font-display text-[24px] font-bold text-ink leading-[1.2]">
              {messages.openTopic.endedHeading}
            </h2>
            <p className="font-body text-[15px] text-muted font-medium max-w-lg mx-auto">
              {messages.openTopic.endedBody}
            </p>
            <Link
              href={exitHref}
              className="inline-flex min-h-[48px] items-center justify-center px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold shadow-[0_3px_0_var(--primary-deep)] transition-colors ui-focus-ring"
            >
              {messages.openTopic.endedAction}
            </Link>
          </div>
        ) : isCompleted && isPracticeOnly ? (
          <div
            data-testid="practice-complete"
            className="p-8 sm:p-10 bg-surface rounded-[var(--radius-lg)] border border-line shadow-[0_3px_0_var(--line)] text-center space-y-6 animate-fade-in motion-reduce:animate-none"
          >
            <div className="flex justify-center">
              <Mascot mood="cheer" size={64} />
            </div>

            <div className="space-y-2 max-w-lg mx-auto">
              <span className="font-body text-[14px] font-bold text-green-ink">
                Lesson complete
              </span>
              <h2 className="font-display text-[26px] sm:text-[30px] font-bold text-ink leading-[1.15]">
                What you explored
              </h2>
              <p className="font-body text-[15px] text-muted font-medium">
                Here is what you looked at and practised in this lesson:
              </p>
            </div>

            {/* Accurate Summary of Explored / Practised Content */}
            <div
              data-testid="mission-summary-card"
              className="p-6 bg-surface-2 border border-line rounded-[var(--radius-md)] max-w-lg mx-auto text-left space-y-4"
            >
              <div>
                <span className="font-body text-[13px] font-bold text-muted">Topic and goal</span>
                <h3 className="font-body text-[16px] font-bold text-ink mt-0.5">{lesson.title}</h3>
                <p className="font-body text-[14px] text-muted font-medium mt-1 leading-[1.45]">
                  {learningGoal}
                </p>
              </div>

              <div className="pt-3 border-t border-line space-y-2">
                <span className="font-body text-[13px] font-bold text-muted">
                  Activities finished ({sessionData.completedActivities.length} steps)
                </span>
                <ul className="space-y-1.5" data-testid="mission-completed-activities">
                  {lesson.activities
                    .filter((act) => sessionData.completedActivities.includes(act.id))
                    .map((act) => (
                      <li
                        key={act.id}
                        className="font-body text-[14px] font-semibold text-ink flex items-start gap-2"
                      >
                        <span className="text-green-ink mt-0.5">
                          <LessonCheckIcon />
                        </span>
                        <span>{act.title}</span>
                      </li>
                    ))}
                </ul>
              </div>

              {/* Strict Non-Mastery Disclaimer */}
              <div
                data-testid="non-mastery-notice"
                className="p-3.5 bg-honey-soft border border-honey-lip rounded-[var(--radius-sm)] font-body text-[13px] text-ink font-medium leading-[1.45]"
              >
                <div className="font-bold text-honey-ink mb-1">Practice only</div>
                <span>{messages.openTopic.completeBody}</span>
              </div>
            </div>

            {/* Clear Choices to Finish or Continue */}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                data-testid="finish-mission-btn"
                onClick={() => router.push(exitHref)}
                className="min-h-[48px] px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold shadow-[0_3px_0_var(--primary-deep)] transition-colors cursor-pointer ui-focus-ring"
              >
                Back to Worlds
              </button>
              <button
                type="button"
                data-testid="continue-explore-btn"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.location.href = exitHref;
                  }
                }}
                className="min-h-[48px] px-6 py-3 bg-surface-2 hover:bg-line text-ink border-2 border-line rounded-[var(--radius-md)] font-body text-[15px] font-bold transition-colors cursor-pointer"
              >
                Try another topic
              </button>
            </div>
          </div>
        ) : isAwaitingNextStep && !pendingResult ? (
          <div
            data-testid="awaiting-next-step"
            className="p-8 bg-surface rounded-[var(--radius-lg)] border border-line text-center space-y-4"
          >
            <h2 className="font-display text-[22px] font-bold text-ink">
              {messages.openTopic.waitingHeading}
            </h2>
            <p className="font-body text-[15px] text-muted font-medium">
              {messages.openTopic.waitingBody}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href={exitHref}
                className="min-h-[48px] inline-flex items-center px-6 py-3 bg-surface-2 hover:bg-line text-ink border-2 border-line rounded-[var(--radius-md)] font-body text-[15px] font-bold"
              >
                {messages.openTopic.waitingLater}
              </Link>
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="retry-next-step-button"
                onClick={handleRetryNextStep}
                className="min-h-[48px] px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold shadow-[0_3px_0_var(--primary-deep)] cursor-pointer disabled:opacity-50 ui-focus-ring"
              >
                {isSubmitting ? messages.openTopic.starting : messages.openTopic.waitingRetry}
              </button>
            </div>
          </div>
        ) : isCompleted ? (
          <div className="p-8 sm:p-10 bg-surface rounded-[var(--radius-lg)] border border-line shadow-[0_3px_0_var(--line)] text-center space-y-6 animate-fade-in motion-reduce:animate-none">
            <div className="flex justify-center">
              <Mascot mood="cheer" size={64} />
            </div>

            <div className="space-y-2 max-w-lg mx-auto">
              <span className="font-body text-[14px] font-bold text-green-ink">
                Lesson complete
              </span>
              <h2 className="font-display text-[26px] sm:text-[30px] font-bold text-ink leading-[1.15]">
                Well done!
              </h2>
              <p className="font-body text-[15px] text-muted font-medium">
                You worked through the ideas step by step and tried things out yourself.
              </p>
            </div>

            <div className="p-5 bg-honey-soft border border-honey-lip rounded-[var(--radius-md)] max-w-md mx-auto flex items-center justify-center gap-3">
              <SparkIcon size={24} />
              <div className="text-left">
                <div className="font-body text-[15px] font-bold text-ink">+15 Sparks earned</div>
                <div className="font-body text-[13px] font-medium text-honey-ink">
                  Added to your Sparks total.
                </div>
              </div>
            </div>

            <div className="p-6 bg-surface-2 border border-line rounded-[var(--radius-md)] max-w-lg mx-auto text-left space-y-3">
              <div className="font-body text-[14px] font-bold text-muted">
                What you learned in this lesson:
              </div>
              <ul className="space-y-2">
                {lesson.learningObjectives.map((obj, i) => (
                  <li
                    key={i}
                    className="font-body text-[14px] font-semibold text-ink flex items-start gap-2"
                  >
                    <span className="text-green-ink mt-0.5">
                      <LessonCheckIcon />
                    </span>
                    <span>{obj}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => router.push(exitHref)}
                className="min-h-[48px] px-8 py-3 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold shadow-[0_3px_0_var(--primary-deep)] transition-colors cursor-pointer ui-focus-ring"
              >
                Back to Worlds
              </button>
            </div>
          </div>
        ) : currentActivity ? (
          <div className="space-y-6">
            <LessonActivityRenderer
              key={`${currentActivity.id}-${retryNonce}`}
              activity={currentActivity}
              isSubmitting={isSubmitting}
              onRespond={handleRespond}
              isFinalActivity={isFinalActivity}
              serverResult={
                pendingResult
                  ? {
                      isCorrect: pendingResult.isCorrect === true,
                      feedback: pendingResult.feedback ?? "",
                    }
                  : null
              }
              onContinue={handleContinue}
              missChoiceFeedback={activeMissChoice ? activeMissChoice.feedback : null}
              onMissChoice={activeMissChoice ? handleMissChoice : undefined}
              feedbackNote={isPracticeOnly ? messages.openTopic.practiceFeedback : undefined}
            />

            {/* Contextual Ask a Question Card */}
            <div
              data-testid="ask-question-card"
              className="bg-surface rounded-[var(--radius-md)] border border-line p-4 sm:p-5 shadow-[0_2px_0_var(--line)] space-y-3"
            >
              <div className="flex items-center gap-2 text-ink">
                <span className="w-6 h-6 rounded-full bg-primary-soft text-primary-deep flex items-center justify-center font-body text-[13px] font-bold">
                  ?
                </span>
                <span className="font-body text-[14px] font-bold text-ink">
                  Have a question about this step?
                </span>
                <span className="font-body text-[13px] font-semibold px-2.5 py-0.5 rounded-full bg-primary-soft text-primary-deep ml-auto">
                  Ask Gaps
                </span>
              </div>

              {/* Thread of previous Q&A on this specific activity */}
              {currentStepQAs.length > 0 && (
                <div data-testid="qa-thread" className="space-y-2.5 pt-1">
                  {currentStepQAs.map((qa) => (
                    <div key={qa.id} className="space-y-1.5" data-testid="qa-exchange">
                      <div className="flex items-start gap-2 bg-surface-2 p-3 rounded-[var(--radius-sm)] border border-line font-body text-[14px]">
                        <span className="font-bold text-muted shrink-0">You:</span>
                        <span className="font-medium text-ink" data-testid="qa-question">
                          {qa.question}
                        </span>
                      </div>
                      <div className="flex items-start gap-2 bg-primary-soft p-3 rounded-[var(--radius-sm)] border border-primary-light font-body text-[14px]">
                        <span className="font-bold text-primary-deep shrink-0">Gaps:</span>
                        <span
                          className="font-medium text-ink leading-[1.45]"
                          data-testid="qa-answer"
                        >
                          {qa.answer}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Provider / Network Error with Retry */}
              {askError && (
                <div
                  data-testid="ask-error-message"
                  className="p-3 bg-feedback-bg border border-feedback-line text-orange-ink rounded-[var(--radius-sm)] font-body text-[14px] font-semibold flex items-center justify-between"
                >
                  <span>{askError}</span>
                  <button
                    type="button"
                    data-testid="ask-retry-button"
                    onClick={handleRetryAsk}
                    className="min-h-[44px] px-3.5 py-2 bg-orange-ink hover:bg-ink text-white rounded-[var(--radius-sm)] font-body text-[13px] font-bold cursor-pointer ui-focus-ring"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Input Form */}
              <form onSubmit={handleAskSubmit} className="flex gap-2 pt-1">
                <input
                  type="search"
                  data-testid="ask-question-input"
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  placeholder="Type a short question about what you see here..."
                  disabled={isAsking}
                  maxLength={300}
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border-2 border-line bg-surface-2 font-body text-[14px] font-medium text-ink placeholder:text-muted focus:border-primary ui-focus-ring"
                />
                <button
                  type="submit"
                  data-testid="ask-question-submit"
                  disabled={isAsking || !questionInput.trim()}
                  className="min-h-[44px] px-4 py-2 rounded-[var(--radius-sm)] bg-primary hover:bg-primary-deep text-white font-body text-[14px] font-bold transition-colors disabled:opacity-50 cursor-pointer shrink-0 ui-focus-ring"
                >
                  {isAsking ? "Thinking..." : "Ask"}
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="p-8 bg-surface rounded-[var(--radius-lg)] border border-line text-center space-y-4">
            <p className="font-body text-[15px] font-bold text-ink">
              No more activities in this lesson.
            </p>
            <Link
              href={exitHref}
              className="inline-flex min-h-[44px] items-center px-6 py-2.5 bg-primary text-white font-body font-bold rounded-[var(--radius-md)] text-[14px]"
            >
              Back to Worlds
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
