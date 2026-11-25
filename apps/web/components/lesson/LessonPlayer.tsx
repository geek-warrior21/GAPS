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
  exitHref = "/learn",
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
          errorJson.error?.message || "Failed to save your choice. Please try again.",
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
        err instanceof Error ? err.message : "Something went wrong. Please try again.",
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
          throw new Error(errorJson.error?.message || "Failed to submit activity response");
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
        err instanceof Error ? err.message : "Something went wrong. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-2 flex flex-col">
      {/* Top Navigation & Status Bar */}
      <header className="bg-surface border-b border-line px-4 sm:px-8 py-4 sticky top-0 z-20">
        {isGeneratedPreview && (
          <div
            data-testid="generated-preview-banner"
            className="max-w-4xl mx-auto mb-3 px-3 py-2 rounded-xl border border-primary-light bg-primary-soft text-ink text-2xs sm:text-xs font-bold flex flex-wrap items-center gap-x-2 gap-y-1"
          >
            <span className="px-2 py-0.5 rounded-full bg-primary text-white font-black uppercase tracking-wider text-2xs">
              {messages.openTopic.previewBadge}
            </span>
            <span className="font-medium">{messages.openTopic.previewNote}</span>
            <span className="font-medium opacity-80" data-testid="generated-preview-sources">
              {contentStatus && contentStatus.sources.length > 0
                ? `${messages.openTopic.previewSources} ${contentStatus.sources.map((src) => src.title).join("; ")}`
                : messages.openTopic.previewNoSources}
            </span>
          </div>
        )}
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href={exitHref}
              className="px-3 py-1.5 rounded-xl border border-line bg-surface-2 hover:bg-surface text-ink text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <span>←</span>
              <span>Back to Learn</span>
            </Link>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-2xs font-extrabold uppercase tracking-wider text-primary">
                  {lesson.subject === "maths" ? "📐 Mathematics" : "⚡ Science"} • Class{" "}
                  {lesson.level}
                </span>
              </div>
              <h1 className="font-display text-[18px] sm:text-[22px] font-bold text-ink leading-tight">
                {lesson.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {sessionData.activeBranch ? (
              <div className="flex items-center gap-1.5 px-3 py-1 bg-orange-soft text-orange-ink border border-feedback-line rounded-full text-xs font-black">
                <span>🎯</span>
                <span>Adaptive Support</span>
              </div>
            ) : isPracticeOnly ? null : (
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-honey-soft text-honey-ink border border-honey-lip rounded-full text-xs font-black">
                <span>✨</span>
                <span>+15 Sparks</span>
              </div>
            )}
          </div>
        </div>

        {/* Step Progress Bar */}
        <div className="max-w-4xl mx-auto mt-4 pt-3 border-t border-line flex flex-col gap-2">
          <div className="flex items-center justify-between text-2xs font-extrabold text-muted">
            {adaptive ? (
              <span data-testid="adaptive-step-label">STEP {adaptive.stepNumber}</span>
            ) : (
              <span>
                ACTIVITY {Math.min(currentActivityIndex + 1, lesson.activities.length)} OF{" "}
                {lesson.activities.length}
              </span>
            )}
            {sessionData.activeBranch ? (
              <span className="px-2 py-0.5 rounded-full bg-orange-soft text-orange-ink border border-feedback-line font-black text-2xs uppercase">
                Remediation: {sessionData.activeBranch.stage.replace("_", " ")}
              </span>
            ) : (
              <span>
                {isCompleted ? "COMPLETED" : isAbandoned ? "ENDED" : currentActivity?.title}
              </span>
            )}
          </div>

          <div className="grid grid-flow-col auto-cols-fr gap-2">
            {lesson.activities.map((act, index) => {
              const isDone = sessionData.completedActivities.includes(act.id);
              const isCurrent = index === currentActivityIndex && !isCompleted;

              let barClass = "bg-line";
              if (isDone) barClass = "bg-primary";
              else if (isCurrent)
                barClass = "bg-primary/40 animate-pulse motion-reduce:animate-none";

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
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8 space-y-6">
        {errorMessage && (
          <div className="p-4 bg-feedback-bg border border-feedback-line text-orange-ink rounded-2xl text-xs font-bold flex items-center justify-between">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-orange-ink hover:text-ink font-black cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Mission Goal & Curiosity Question Header Card */}
        {!isCompleted && !isAbandoned && (
          <div
            data-testid="mission-card"
            className="p-5 bg-surface rounded-3xl border border-line shadow-2xs space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-2xs font-black uppercase tracking-wider text-primary flex items-center gap-1.5">
                <span>🎯</span>
                <span>Mission Goal</span>
              </span>
              <span
                data-testid="session-pace-note"
                className="text-3xs font-bold text-muted bg-surface-2 px-2.5 py-0.5 rounded-full border border-line"
              >
                ⏱️ ~3–5 min exploration • No timer, learn at your own pace
              </span>
            </div>
            <p
              className="text-sm font-extrabold text-ink leading-relaxed"
              data-testid="mission-goal"
            >
              {learningGoal}
            </p>
            {curiosityQuestion && (
              <div className="pt-2 border-t border-line/60 flex items-start gap-2 text-xs">
                <span className="text-orange-ink font-extrabold shrink-0" aria-hidden="true">
                  ❓ Curiosity Question:
                </span>
                <span className="text-xs font-semibold text-ink" data-testid="curiosity-question">
                  {curiosityQuestion}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Adaptive Remediation Indicator */}
        {sessionData.activeBranch && (
          <div className="p-4 bg-feedback-bg border border-feedback-line rounded-2xl flex items-center justify-between text-orange-ink animate-fade-in motion-reduce:animate-none">
            <div className="flex items-center gap-2">
              <span className="text-base">💡</span>
              <span className="text-xs font-extrabold">
                Targeted remediation active: addressing misconception with hands-on practice & fresh
                check
              </span>
            </div>
            <span className="text-2xs font-black uppercase tracking-wider bg-orange-soft border border-feedback-line px-2.5 py-1 rounded-lg">
              Step: {sessionData.activeBranch.stage.replace("_", " ")}
            </span>
          </div>
        )}

        {/* Ended / Abandoned Session Recovery Screen (R9) */}
        {isAbandoned ? (
          <div
            data-testid="lesson-ended"
            className="p-8 sm:p-12 bg-surface rounded-3xl border border-line shadow-xs text-center space-y-6 animate-fade-in motion-reduce:animate-none"
          >
            <h2 className="font-display text-2xl font-bold text-ink">
              {messages.openTopic.endedHeading}
            </h2>
            <p className="text-sm text-muted font-medium max-w-lg mx-auto">
              {messages.openTopic.endedBody}
            </p>
            <Link
              href={exitHref}
              className="inline-block px-8 py-3.5 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors"
            >
              {messages.openTopic.endedAction}
            </Link>
          </div>
        ) : isCompleted && isPracticeOnly ? (
          <div
            data-testid="practice-complete"
            className="p-8 sm:p-12 bg-surface rounded-3xl border border-line shadow-xs text-center space-y-6 animate-fade-in motion-reduce:animate-none"
          >
            <div className="w-16 h-16 mx-auto rounded-3xl bg-green-soft text-green-ink flex items-center justify-center text-3xl shadow-inner">
              ✨
            </div>

            <div className="space-y-2 max-w-lg mx-auto">
              <span className="text-2xs font-black uppercase tracking-wider text-green-ink">
                Mission Complete
              </span>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-ink">
                Exploration Summary
              </h2>
              <p className="text-sm text-muted font-medium">
                Here is what you investigated and practised during this session:
              </p>
            </div>

            {/* Accurate Summary of Explored / Practised Content */}
            <div
              data-testid="mission-summary-card"
              className="p-6 bg-surface-2/60 border border-line rounded-2xl max-w-lg mx-auto text-left space-y-4"
            >
              <div>
                <span className="text-3xs font-black uppercase tracking-wider text-muted">
                  Topic & Learning Goal
                </span>
                <h3 className="text-sm font-extrabold text-ink mt-0.5">{lesson.title}</h3>
                <p className="text-xs text-muted font-medium mt-1 leading-relaxed">
                  {learningGoal}
                </p>
              </div>

              <div className="pt-3 border-t border-line/60 space-y-2">
                <span className="text-3xs font-black uppercase tracking-wider text-muted">
                  Activities Completed ({sessionData.completedActivities.length} steps)
                </span>
                <ul className="space-y-1.5" data-testid="mission-completed-activities">
                  {lesson.activities
                    .filter((act) => sessionData.completedActivities.includes(act.id))
                    .map((act) => (
                      <li
                        key={act.id}
                        className="text-xs font-semibold text-ink flex items-start gap-2"
                      >
                        <span className="text-green-ink font-black">✓</span>
                        <span>{act.title}</span>
                      </li>
                    ))}
                </ul>
              </div>

              {/* Strict Non-Mastery Disclaimer */}
              <div
                data-testid="non-mastery-notice"
                className="p-3 bg-honey-soft border border-honey-lip rounded-xl text-2xs text-ink font-medium leading-relaxed"
              >
                <div className="font-extrabold text-honey-ink flex items-center gap-1.5 mb-1">
                  <span>ℹ️</span>
                  <span>Open-Topic Practice Only</span>
                </div>
                <span>
                  {messages.openTopic.completeBody} This session provided hands-on inquiry and
                  immediate feedback, but practice only never establishes verified curriculum
                  mastery.
                </span>
              </div>
            </div>

            {/* Clear Choices to Finish or Continue */}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                data-testid="finish-mission-btn"
                onClick={() => router.push(exitHref)}
                className="px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold shadow-xs transition-colors cursor-pointer"
              >
                Finish & Return to Curriculum
              </button>
              <button
                type="button"
                data-testid="continue-explore-btn"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.location.href = exitHref;
                  }
                }}
                className="px-6 py-3 bg-surface-2 hover:bg-line text-ink border border-line rounded-xl text-sm font-bold transition-colors cursor-pointer"
              >
                Explore Another Topic
              </button>
            </div>
          </div>
        ) : isAwaitingNextStep && !pendingResult ? (
          <div
            data-testid="awaiting-next-step"
            className="p-8 bg-surface rounded-3xl border border-line text-center space-y-4"
          >
            <h2 className="text-lg font-extrabold text-ink">{messages.openTopic.waitingHeading}</h2>
            <p className="text-sm text-muted font-medium">{messages.openTopic.waitingBody}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href={exitHref}
                className="px-6 py-3 bg-surface-2 hover:bg-line text-ink border border-line rounded-2xl text-sm font-bold"
              >
                {messages.openTopic.waitingLater}
              </Link>
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="retry-next-step-button"
                onClick={handleRetryNextStep}
                className="px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? messages.openTopic.starting : messages.openTopic.waitingRetry}
              </button>
            </div>
          </div>
        ) : isCompleted ? (
          <div className="p-8 sm:p-12 bg-surface rounded-3xl border border-line shadow-xs text-center space-y-8 animate-fade-in motion-reduce:animate-none">
            <div className="w-20 h-20 mx-auto rounded-3xl bg-green-soft text-green-ink flex items-center justify-center text-4xl shadow-inner">
              🎉
            </div>

            <div className="space-y-2 max-w-lg mx-auto">
              <span className="text-xs font-black uppercase tracking-wider text-green-ink">
                Lesson Concluded
              </span>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-ink">
                Outstanding Effort!
              </h2>
              <p className="text-sm text-muted font-medium">
                You worked through the concepts, investigated the model hands-on, and verified your
                understanding.
              </p>
            </div>

            <div className="p-6 bg-honey-soft border border-honey-lip rounded-2xl max-w-md mx-auto flex items-center justify-center gap-3">
              <span className="text-3xl">✨</span>
              <div className="text-left">
                <div className="text-sm font-extrabold text-ink">
                  +15 Sparks Added to Your Ledger
                </div>
                <div className="text-xs font-medium text-honey-ink">
                  Evidence of independent participation recorded.
                </div>
              </div>
            </div>

            <div className="p-6 bg-surface-2/40 border border-line rounded-2xl max-w-lg mx-auto text-left space-y-3">
              <div className="text-xs font-extrabold text-muted uppercase tracking-wider">
                What you learned in this lesson:
              </div>
              <ul className="space-y-2">
                {lesson.learningObjectives.map((obj, i) => (
                  <li key={i} className="text-xs font-bold text-ink flex items-start gap-2">
                    <span className="text-green-ink font-black">✓</span>
                    <span>{obj}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => router.push(exitHref)}
                className="px-8 py-3.5 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer"
              >
                Return to Curriculum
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
              className="bg-surface rounded-2xl border border-primary/20 p-4 sm:p-5 shadow-xs space-y-3"
            >
              <div className="flex items-center gap-2 text-ink">
                <span className="w-6 h-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-xs font-black">
                  ?
                </span>
                <span className="text-xs font-extrabold text-ink">
                  Have a question about this step?
                </span>
                <span className="text-3xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/15 text-primary ml-auto">
                  Ask Gaps
                </span>
              </div>

              {/* Thread of previous Q&A on this specific activity */}
              {currentStepQAs.length > 0 && (
                <div data-testid="qa-thread" className="space-y-2.5 pt-1">
                  {currentStepQAs.map((qa) => (
                    <div key={qa.id} className="space-y-1.5" data-testid="qa-exchange">
                      <div className="flex items-start gap-2 bg-surface-2 p-2.5 rounded-xl border border-line text-xs">
                        <span className="font-extrabold text-muted shrink-0">You:</span>
                        <span className="font-medium text-ink" data-testid="qa-question">
                          {qa.question}
                        </span>
                      </div>
                      <div className="flex items-start gap-2 bg-primary/10 p-2.5 rounded-xl border border-primary/20 text-xs">
                        <span className="font-extrabold text-primary shrink-0">Gaps:</span>
                        <span
                          className="font-medium text-ink leading-relaxed"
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
                  className="p-3 bg-feedback-bg border border-feedback-line text-orange-ink rounded-xl text-xs font-bold flex items-center justify-between"
                >
                  <span>{askError}</span>
                  <button
                    type="button"
                    data-testid="ask-retry-button"
                    onClick={handleRetryAsk}
                    className="px-3 py-1 bg-orange hover:bg-orange-ink text-white rounded-lg text-2xs font-extrabold cursor-pointer"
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
                  className="flex-1 min-h-10 px-3.5 py-2 rounded-xl border border-line bg-surface-2 text-xs font-medium text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <button
                  type="submit"
                  data-testid="ask-question-submit"
                  disabled={isAsking || !questionInput.trim()}
                  className="min-h-10 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {isAsking ? "Thinking..." : "Ask"}
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="p-8 bg-surface rounded-3xl border border-line text-center space-y-4">
            <p className="text-sm font-bold text-ink">No more activities in this lesson.</p>
            <Link
              href={exitHref}
              className="inline-block px-6 py-2.5 bg-primary text-white font-bold rounded-xl text-xs"
            >
              Return to Learn
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
