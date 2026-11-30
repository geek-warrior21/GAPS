"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type {
  ComebackCardDto,
  LearningSessionDto,
  RequestHelpRequest,
  RequestHelpResponse,
  RichTextDto,
  StepDto,
  SubmitAttemptResponse,
} from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import type { StatusType } from "@/components/ui/StatusIcon";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { Screen } from "../screen/Screen";
import {
  didBeliefLightUp,
  extractItemFromStep,
  extractScreenComponents,
  getBossMetaForConcept,
  getInitialOrderTokens,
  isItemStep,
  isSummaryStep,
  type HelpRouteKey,
} from "./item-helpers";
import { ItemElementRenderer, type ActiveHelpCard, type ItemSlotBlock } from "./item-registry";
import { SessionElementRenderer, type SummaryChangedSkill } from "./feedback-registry";

interface SessionPlayerProps {
  session: LearningSessionDto;
  initialStep: StepDto;
  initialConceptStatuses?: Record<string, StatusType>;
  recommendedNextConceptId?: string | null;
  onSparksAwarded?: (amount: number) => void;
  onSessionComplete?: () => void;
  onExit?: () => void;
  onPracticeConcept?: (conceptId: string) => void;
}

const ROUTE_TITLES: Record<HelpRouteKey, string> = {
  picture: "Another way to see it",
  everyday: "Another way to see it",
  steps: "Another way to see it",
};

interface PendingAttempt {
  readonly signature: string;
  readonly clientAttemptId: string;
  readonly latencyMs: number;
}

interface NotYetState {
  readonly misconceptionId: string | null;
  readonly hintSegments?: RichTextDto;
  readonly fallbackMessage?: RichTextDto;
  readonly fallbackText?: string | null;
  readonly previousAnswer: string;
  readonly inlineHelpText?: RichTextDto | null;
}

interface CorrectBannerState {
  readonly assisted: boolean;
  readonly sparksAwarded: number;
  readonly nextStep: StepDto | null;
  readonly sessionCompleted: boolean;
}

interface LitUpCelebrationState {
  readonly conceptId: string;
  readonly previousStatus: StatusType;
  readonly newStatus: "demonstrated" | "retained";
  readonly sparksAwarded: number;
  readonly comebackCard?: ComebackCardDto | null;
  readonly queuedNextStep: StepDto | null;
  readonly sessionCompleted: boolean;
}

interface EscalateState {
  readonly queuedNextStep: StepDto;
}

interface BossResultState {
  readonly hit: boolean;
  readonly nextStep: StepDto | null;
  readonly sessionCompleted: boolean;
}

function isScreenRetryStep(step: StepDto): boolean {
  if (step.kind !== "screen") return false;
  return step.screen.components.some((comp) => {
    if (comp.c !== "feedback.panel") return false;
    const variant = (comp.content as { variant?: string } | undefined)?.variant;
    return variant !== "escalate" && variant !== "correct";
  });
}

export function SessionPlayer({
  session,
  initialStep,
  initialConceptStatuses,
  recommendedNextConceptId = null,
  onSparksAwarded,
  onSessionComplete,
  onExit,
  onPracticeConcept,
}: SessionPlayerProps) {
  const [currentStep, setCurrentStep] = useState<StepDto>(initialStep);
  const [seenItemIds, setSeenItemIds] = useState<string[]>(() => {
    const initItem = extractItemFromStep(initialStep);
    return initItem ? [initItem.id] : [];
  });
  const [rawAnswer, setRawAnswer] = useState<string>(() => {
    const initItem = extractItemFromStep(initialStep);
    return initItem && initItem.input.kind === "order"
      ? getInitialOrderTokens(initItem).join(", ")
      : "";
  });
  const [reflectChoice, setReflectChoice] = useState<
    "picture" | "everyday" | "steps" | "example" | "hint" | undefined
  >(undefined);
  const [reflectConfidence, setReflectConfidence] = useState<
    "lost" | "getting_there" | "got_it" | undefined
  >(undefined);
  const [padResetNonce, setPadResetNonce] = useState<number>(0);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fallbackFeedback, setFallbackFeedback] = useState<string | null>(null);

  const [assistanceUsed, setAssistanceUsed] = useState<0 | 1 | 2 | 3>(0);
  const [hintRung, setHintRung] = useState<number>(0);
  const [activeHelp, setActiveHelp] = useState<ActiveHelpCard | null>(null);
  const [isLoadingHelp, setIsLoadingHelp] = useState<boolean>(false);
  const [anotherWayOpen, setAnotherWayOpen] = useState<boolean>(false);

  const [lastAttemptItemId, setLastAttemptItemId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<1 | 2>(1);
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null);

  // Prompt 13 rich feedback/celebration/escalation states
  const [notYetState, setNotYetState] = useState<NotYetState | null>(null);
  const [inlineFormatBanner, setInlineFormatBanner] = useState<"not_simplified" | "clarify" | null>(
    null,
  );
  const [correctBanner, setCorrectBanner] = useState<CorrectBannerState | null>(null);
  const [litUpCelebration, setLitUpCelebration] = useState<LitUpCelebrationState | null>(null);
  const [escalateState, setEscalateState] = useState<EscalateState | null>(null);
  const [localSummaryState, setLocalSummaryState] = useState<{
    itemsDone: number;
    sparksEarned: number;
    note?: string | null;
  } | null>(null);

  // Track server-reported status history & changed skills without inferring mastery on client
  const [conceptStatuses, setConceptStatuses] = useState<Record<string, StatusType>>(
    () => initialConceptStatuses ?? {},
  );
  const [changedSkills, setChangedSkills] = useState<SummaryChangedSkill[]>([]);
  const [resolvedCount, setResolvedCount] = useState<number>(0);
  const [sessionSparksEarned, setSessionSparksEarned] = useState<number>(0);
  const [bossHits, setBossHits] = useState<number>(0);
  const [bossResultState, setBossResultState] = useState<BossResultState | null>(null);
  const [bossExitPromptOpen, setBossExitPromptOpen] = useState<boolean>(false);
  const [bossAskedLeaveOnce, setBossAskedLeaveOnce] = useState<boolean>(false);

  const itemStartTimeRef = useRef<number | null>(null);
  const inFlightSubmitRef = useRef<boolean>(false);
  const correctTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (correctBanner || activeHelp || notYetState || bossResultState || fallbackFeedback) {
      feedbackScrollRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [correctBanner, activeHelp, notYetState, bossResultState, fallbackFeedback]);

  useEffect(() => {
    if (itemStartTimeRef.current === null) {
      itemStartTimeRef.current = Date.now();
    }
    return () => {
      if (correctTimerRef.current) {
        clearTimeout(correctTimerRef.current);
      }
    };
  }, []);

  const isBossMode = session.mode === "boss";

  const clearCorrectTimer = useCallback(() => {
    if (correctTimerRef.current) {
      clearTimeout(correctTimerRef.current);
      correctTimerRef.current = null;
    }
  }, []);

  const advanceToStep = useCallback(
    (next: StepDto, options?: { keepRawAnswer?: boolean }) => {
      clearCorrectTimer();
      setCurrentStep(next);
      setErrorMsg(null);
      setActiveHelp(null);
      setAnotherWayOpen(false);
      setPendingAttempt(null);
      setInlineFormatBanner(null);
      setCorrectBanner(null);
      setBossResultState(null);
      setEscalateState(null);

      const nextItem = extractItemFromStep(next);
      if (nextItem) {
        const nextItemId = nextItem.id;
        const sameItem = nextItemId === lastAttemptItemId && seenItemIds.includes(nextItemId);

        setSeenItemIds((prev) => (prev.includes(nextItemId) ? prev : [...prev, nextItemId]));

        if (!options?.keepRawAnswer) {
          setRawAnswer(
            nextItem.input.kind === "order" ? getInitialOrderTokens(nextItem).join(", ") : "",
          );
          setPadResetNonce((n) => n + 1);
        }

        const isRetryScreen =
          next.kind === "feedback_then_retry" || next.kind === "clarify" || isScreenRetryStep(next);

        if (sameItem && isRetryScreen) {
          if (next.kind === "feedback_then_retry" || next.kind === "screen") {
            setRetryCount(2);
          }
        } else {
          setNotYetState(null);
          setRetryCount(1);
          setLastAttemptItemId(nextItemId);
          setAssistanceUsed(0);
          setHintRung(0);
          itemStartTimeRef.current = Date.now();
        }
        setFallbackFeedback(null);
      } else {
        setNotYetState(null);
        setFallbackFeedback(null);
      }
      setReflectChoice(undefined);
      setReflectConfidence(undefined);
    },
    [clearCorrectTimer, lastAttemptItemId, seenItemIds],
  );

  const finalizeAfterResolution = useCallback(
    (nextStep: StepDto | null, sessionCompleted: boolean, fallbackSummaryNote?: string | null) => {
      clearCorrectTimer();
      setCorrectBanner(null);
      setLitUpCelebration(null);
      setEscalateState(null);
      if (nextStep) {
        advanceToStep(nextStep);
      } else if (sessionCompleted) {
        setLocalSummaryState({
          itemsDone: Math.max(1, resolvedCount),
          sparksEarned: sessionSparksEarned,
          note: fallbackSummaryNote,
        });
      } else if (onSessionComplete) {
        onSessionComplete();
      }
    },
    [advanceToStep, clearCorrectTimer, onSessionComplete, resolvedCount, sessionSparksEarned],
  );

  const handleImmediateExit = useCallback(() => {
    clearCorrectTimer();
    if (onExit) {
      onExit();
    } else if (onSessionComplete) {
      onSessionComplete();
    }
  }, [clearCorrectTimer, onExit, onSessionComplete]);

  const handleExitClick = () => {
    if (isBossMode && currentStep.kind !== "summary" && !bossAskedLeaveOnce) {
      setBossAskedLeaveOnce(true);
      setBossExitPromptOpen(true);
      return;
    }
    handleImmediateExit();
  };

  const handleExit = handleImmediateExit;

  const requestHelp = async (req: RequestHelpRequest, title: string, forNotYet = false) => {
    if (isBossMode || isLoadingHelp) return;
    setIsLoadingHelp(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/sessions/${session.id}/help`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(err.error?.message || "Could not load help right now.");
      }
      const data = (await res.json()) as RequestHelpResponse;
      if (forNotYet && data.kind === "hint" && Array.isArray(data.content)) {
        setNotYetState((prev) =>
          prev
            ? {
                ...prev,
                inlineHelpText: data.content as RichTextDto,
              }
            : prev,
        );
      } else {
        if (forNotYet) {
          setNotYetState(null);
        }
        setActiveHelp({
          kind: data.kind,
          title,
          content: data.content,
        });
      }
      const clampedLevel = Math.min(3, Math.max(0, data.assistanceLevel)) as 0 | 1 | 2 | 3;
      setAssistanceUsed((prev) => (clampedLevel > prev ? clampedLevel : prev));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load help right now.");
    } finally {
      setIsLoadingHelp(false);
    }
  };

  const handleRequestHint = () => {
    const nextRung = hintRung >= 3 ? 1 : hintRung + 1;
    setHintRung(nextRung);
    setAnotherWayOpen(false);
    void requestHelp({ kind: "hint", rung: nextRung as 1 | 2 | 3 }, `Hint ${nextRung}`);
  };

  const handleNotYetHintOrExample = () => {
    if (hintRung >= 3) {
      void requestHelp({ kind: "worked_example" }, "Here's one worked out", true);
      return;
    }
    const nextRung = hintRung + 1;
    setHintRung(nextRung);
    void requestHelp({ kind: "hint", rung: nextRung as 1 | 2 | 3 }, `Hint ${nextRung}`, true);
  };

  const handleRequestAnotherWay = (route: HelpRouteKey) => {
    void requestHelp({ kind: "explanation", route }, ROUTE_TITLES[route]);
  };

  const handleRequestExample = () => {
    setAnotherWayOpen(false);
    void requestHelp({ kind: "worked_example" }, "Here's one worked out");
  };

  const handleContinueAfterSupport = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const hasReflectPayload = Boolean(reflectChoice || reflectConfidence);
      const res = await fetch(`/api/v1/sessions/${session.id}/advance`, {
        method: "POST",
        ...(hasReflectPayload
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...(reflectChoice ? { reflectChoice } : {}),
                ...(reflectConfidence ? { reflectConfidence } : {}),
              }),
            }
          : {}),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(err.error?.message || "Could not continue session");
      }
      const data = (await res.json()) as {
        step?: StepDto | null;
        nextStep?: StepDto | null;
        sessionCompleted?: boolean;
      };
      const upcoming = data.step ?? data.nextStep ?? null;
      if (upcoming) {
        advanceToStep(upcoming);
      } else if (data.sessionCompleted) {
        setLocalSummaryState({
          itemsDone: Math.max(1, resolvedCount),
          sparksEarned: sessionSparksEarned,
        });
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error advancing step");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitAttempt = async () => {
    const item = extractItemFromStep(currentStep);
    if (!item) return;
    if (
      !rawAnswer.trim() ||
      inFlightSubmitRef.current ||
      isSubmitting ||
      correctBanner ||
      bossResultState
    ) {
      return;
    }

    const isScreenRetry = isScreenRetryStep(currentStep);
    const effectiveTry: 1 | 2 =
      (currentStep.kind === "feedback_then_retry" || isScreenRetry) && lastAttemptItemId === item.id
        ? 2
        : retryCount;
    const signature = `${item.id}:${effectiveTry}:${rawAnswer.trim()}:${assistanceUsed}`;

    const reusedPending = pendingAttempt && pendingAttempt.signature === signature;
    const attemptId = reusedPending ? pendingAttempt.clientAttemptId : crypto.randomUUID();
    const attemptLatencyMs = reusedPending
      ? pendingAttempt.latencyMs
      : itemStartTimeRef.current === null
        ? 0
        : Math.max(0, Date.now() - itemStartTimeRef.current);

    setPendingAttempt({
      signature,
      clientAttemptId: attemptId,
      latencyMs: attemptLatencyMs,
    });

    inFlightSubmitRef.current = true;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/v1/sessions/${session.id}/attempt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientAttemptId: attemptId,
          itemInstanceId: item.id,
          rawAnswer: rawAnswer.trim(),
          assistanceLevel: assistanceUsed,
          tryNo: effectiveTry,
          latencyMs: attemptLatencyMs,
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(err.error?.message || "Could not check your answer");
      }

      const data = (await res.json()) as SubmitAttemptResponse;

      if (data.sparksAwarded > 0) {
        setSessionSparksEarned((prev) => prev + data.sparksAwarded);
        if (onSparksAwarded) {
          onSparksAwarded(data.sparksAwarded);
        }
      }

      // Sync belief state from server without inferring mastery locally
      let litUpTo: "demonstrated" | "retained" | null = null;
      let prevStatusBeforeAttempt: StatusType = conceptStatuses[item.conceptId] ?? "not_assessed";
      if (data.belief) {
        const cid = data.belief.conceptId;
        prevStatusBeforeAttempt = conceptStatuses[cid] ?? "not_assessed";
        litUpTo = didBeliefLightUp(prevStatusBeforeAttempt, data.belief);
        const nextStatus = data.belief.status as StatusType;
        setConceptStatuses((prev) => ({ ...prev, [cid]: nextStatus }));
        if (nextStatus !== prevStatusBeforeAttempt) {
          setChangedSkills((prev) => {
            const idx = prev.findIndex((s) => s.conceptId === cid);
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = { conceptId: cid, status: nextStatus };
              return copy;
            }
            return [...prev, { conceptId: cid, status: nextStatus }];
          });
        }
      }

      setLastAttemptItemId(item.id);
      setPendingAttempt(null);

      // 1. Format retries (R20: not_simplified / unparseable keep AnswerPad open + previous answer intact)
      if (data.outcome === "not_simplified") {
        setInlineFormatBanner("not_simplified");
        setNotYetState(null);
        return;
      }
      if (data.outcome === "unparseable") {
        setInlineFormatBanner("clarify");
        setNotYetState(null);
        return;
      }

      setInlineFormatBanner(null);

      // 2. First incorrect try (Not yet) -> collapses pad on mobile, preserves previous answer
      if (
        data.outcome === "incorrect" &&
        data.tryAgain &&
        data.nextStep &&
        (data.nextStep.kind === "feedback_then_retry" || data.nextStep.kind === "screen")
      ) {
        setCurrentStep(data.nextStep);
        setRetryCount(2);
        setActiveHelp(null);
        let nextHintSegments: RichTextDto | undefined;
        let nextFallbackMessage: RichTextDto | undefined;
        if (data.nextStep.kind === "feedback_then_retry") {
          nextHintSegments = data.nextStep.hint;
          nextFallbackMessage = data.nextStep.message;
        } else {
          const hintComp = data.nextStep.screen.components.find((comp) => comp.c === "hint.card");
          const refComp = data.nextStep.screen.components.find(
            (comp) => comp.c === "explain.refutation",
          );
          const hintContent = hintComp?.content as { segments?: RichTextDto } | undefined;
          const refContent = refComp?.content as { whyItSlips?: string } | undefined;
          if (hintContent?.segments) {
            nextHintSegments = hintContent.segments;
          } else if (refContent?.whyItSlips) {
            nextHintSegments = [{ t: "text", v: refContent.whyItSlips }];
          }
          nextFallbackMessage = [{ t: "text", v: data.feedback }];
        }
        setNotYetState({
          misconceptionId: data.misconceptionId ?? null,
          hintSegments: nextHintSegments,
          fallbackMessage: nextFallbackMessage,
          fallbackText: data.feedback,
          previousAnswer: rawAnswer.trim(),
        });
        return;
      }

      // Item is now resolved
      setResolvedCount((c) => c + 1);
      setNotYetState(null);

      // 2b. Boss battle item resolution -> quick inline Hit! / Not yet result + auto-advance
      if (isBossMode) {
        const hit = data.outcome === "correct";
        if (hit) {
          setBossHits((h) => h + 1);
        }
        const queuedNext = data.nextStep ?? null;
        const completedFlag = data.sessionCompleted;
        setBossResultState({
          hit,
          nextStep: queuedNext,
          sessionCompleted: completedFlag,
        });
        clearCorrectTimer();
        correctTimerRef.current = setTimeout(() => {
          setBossResultState(null);
          if (queuedNext) {
            advanceToStep(queuedNext);
          } else if (completedFlag) {
            setLocalSummaryState(
              (prev) =>
                prev ?? {
                  itemsDone: resolvedCount + 1,
                  sparksEarned: sessionSparksEarned + data.sparksAwarded,
                  note: data.feedback,
                },
            );
          }
        }, 1000);
        return;
      }

      // 3. Concept lit up celebration (demonstrated or retained transition from server response)
      if (litUpTo) {
        setLitUpCelebration({
          conceptId: data.belief?.conceptId ?? item.conceptId,
          previousStatus: prevStatusBeforeAttempt,
          newStatus: litUpTo,
          sparksAwarded: data.sparksAwarded,
          comebackCard: data.comebackCard,
          queuedNextStep: data.nextStep ?? null,
          sessionCompleted: data.sessionCompleted,
        });
        return;
      }

      // 4. Correct outcome without new lit-up transition -> green banner + auto-advance 1.2s / Next button
      if (data.outcome === "correct") {
        const queuedNext = data.nextStep ?? null;
        const completedFlag = data.sessionCompleted;
        const summaryFallbackNote = data.feedback;
        setCorrectBanner({
          assisted: assistanceUsed > 0,
          sparksAwarded: data.sparksAwarded,
          nextStep: queuedNext,
          sessionCompleted: completedFlag,
        });
        clearCorrectTimer();
        correctTimerRef.current = setTimeout(() => {
          setCorrectBanner(null);
          if (queuedNext) {
            advanceToStep(queuedNext);
          } else if (completedFlag) {
            setLocalSummaryState(
              (prev) =>
                prev ?? {
                  itemsDone: resolvedCount + 1,
                  sparksEarned: sessionSparksEarned + data.sparksAwarded,
                  note: summaryFallbackNote,
                },
            );
          } else if (onSessionComplete) {
            onSessionComplete();
          }
        }, 1200);
        return;
      }

      // 5. Escalation (R8 REQUEST_REVIEW or R7 REVIEW_PREREQUISITE after repeated difficulty)
      if (
        (data.teachingAction === "REQUEST_REVIEW" ||
          data.teachingAction === "REVIEW_PREREQUISITE") &&
        data.nextStep &&
        isItemStep(data.nextStep)
      ) {
        setEscalateState({ queuedNextStep: data.nextStep });
        return;
      }

      // 6. Regular step transition (next item, explanation, worked_example, or summary)
      if (data.nextStep) {
        advanceToStep(data.nextStep);
      } else if (data.sessionCompleted) {
        setLocalSummaryState({
          itemsDone: resolvedCount + 1,
          sparksEarned: sessionSparksEarned + data.sparksAwarded,
          note: data.feedback,
        });
      } else {
        setFallbackFeedback(data.feedback);
      }
    } catch {
      setErrorMsg("Network error while checking your answer. Please try again.");
    } finally {
      inFlightSubmitRef.current = false;
      setIsSubmitting(false);
    }
  };

  // Full-screen Concept lit up celebration
  if (litUpCelebration) {
    const queuedNextConcept =
      extractItemFromStep(litUpCelebration.queuedNextStep)?.conceptId ?? recommendedNextConceptId;

    return (
      <SessionElementRenderer
        block={{
          id: `lit-up-${litUpCelebration.conceptId}`,
          type: "celebrate.lit_up",
          props: {
            conceptId: litUpCelebration.conceptId,
            previousStatus: litUpCelebration.previousStatus,
            newStatus: litUpCelebration.newStatus,
            sparksAwarded: litUpCelebration.sparksAwarded,
            comebackCard: litUpCelebration.comebackCard,
            nextConceptId: queuedNextConcept,
            nextConceptStatus: queuedNextConcept
              ? (conceptStatuses[queuedNextConcept] ?? "not_assessed")
              : "not_assessed",
            onKeepGoing: () =>
              finalizeAfterResolution(
                litUpCelebration.queuedNextStep,
                litUpCelebration.sessionCompleted,
              ),
            onTakeBreak: handleExit,
          },
        }}
      />
    );
  }

  // Synthesized or explicit session summary
  if (localSummaryState || isSummaryStep(currentStep)) {
    const summaryScreenComp =
      currentStep.kind === "screen"
        ? currentStep.screen.components.find((comp) => comp.c === "summary.card")
        : undefined;
    const summaryScreenContent = summaryScreenComp?.content as
      | {
          itemsDone?: number;
          sparksEarned?: number;
          changedSkills?: Array<{ conceptId: string; status: StatusType }>;
        }
      | undefined;

    const itemsDone =
      currentStep.kind === "summary"
        ? Math.max(currentStep.summary.itemsAttempted, resolvedCount)
        : currentStep.kind === "screen"
          ? Math.max(summaryScreenContent?.itemsDone ?? 0, resolvedCount)
          : (localSummaryState?.itemsDone ?? Math.max(1, resolvedCount));
    const sparksEarned =
      currentStep.kind === "summary"
        ? Math.max(currentStep.summary.sparksEarned, sessionSparksEarned)
        : currentStep.kind === "screen"
          ? Math.max(summaryScreenContent?.sparksEarned ?? 0, sessionSparksEarned)
          : (localSummaryState?.sparksEarned ?? sessionSparksEarned);
    const summaryChanged =
      changedSkills.length > 0
        ? changedSkills
        : currentStep.kind === "summary"
          ? currentStep.summary.conceptsUpdated.map((cid) => ({
              conceptId: cid,
              status: conceptStatuses[cid] ?? ("developing" as StatusType),
            }))
          : (summaryScreenContent?.changedSkills ?? []);
    const summaryNote =
      currentStep.kind === "summary"
        ? currentStep.summary.note
        : currentStep.kind === "screen"
          ? ((summaryScreenComp?.props as { line?: string } | undefined)?.line ?? null)
          : localSummaryState?.note;

    const topBarBlock: ItemSlotBlock<"item.top_bar"> = {
      id: "summary-top-bar",
      type: "item.top_bar",
      props: {
        conceptId: session.focusConceptId ?? "",
        mode: session.mode,
        seenItemCount: Math.max(1, seenItemIds.length),
        stepSeq:
          currentStep.kind === "summary" || currentStep.kind === "screen"
            ? currentStep.stepSeq
            : session.stepSeq,
        bossHits,
        onExit: handleExit,
      },
    };

    if (isBossMode && currentStep.kind === "summary") {
      const bossMeta = getBossMetaForConcept(session.focusConceptId);
      const defeated = currentStep.summary.note.startsWith("Victory!") || bossHits >= 6;
      const weakConcepts = currentStep.summary.conceptsUpdated.slice(0, 2).map((cid) => ({
        conceptId: cid,
        status: conceptStatuses[cid] ?? ("developing" as StatusType),
      }));

      return (
        <div className="min-h-screen bg-ground paper flex flex-col">
          <main className="flex-1 flex items-center justify-center px-4 py-8">
            <SessionElementRenderer
              block={{
                id: "boss-summary",
                type: "summary.boss",
                props: {
                  chapterId: bossMeta.chapterId,
                  bossName: bossMeta.name,
                  defeated,
                  sparksEarned: Math.max(currentStep.summary.sparksEarned, sessionSparksEarned),
                  weakConcepts,
                  onBackToPlay: handleExit,
                  onPractiseConcept: (cid) => {
                    if (onPracticeConcept) {
                      onPracticeConcept(cid);
                    } else {
                      handleExit();
                    }
                  },
                },
              }}
            />
          </main>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-ground paper flex flex-col">
        <ItemElementRenderer block={topBarBlock} />
        <main className="flex-1 flex items-center justify-center px-4 py-6">
          <SessionElementRenderer
            block={{
              id: "session-summary",
              type: "summary.session",
              props: {
                itemsDone,
                changedSkills: summaryChanged,
                sparksEarned,
                nextConceptId: recommendedNextConceptId ?? session.focusConceptId,
                nextConceptStatus: recommendedNextConceptId
                  ? (conceptStatuses[recommendedNextConceptId] ?? "not_assessed")
                  : "not_assessed",
                note: summaryNote,
                onBackHome: onSessionComplete ?? handleExit,
              },
            }}
          />
        </main>
      </div>
    );
  }

  const activeItemFromStep = extractItemFromStep(currentStep);
  const activeConceptId = activeItemFromStep?.conceptId ?? session.focusConceptId;

  // Escalation (R8) screen
  if (escalateState) {
    const topBarBlock: ItemSlotBlock<"item.top_bar"> = {
      id: "escalate-top-bar",
      type: "item.top_bar",
      props: {
        conceptId: activeConceptId ?? "",
        mode: session.mode,
        seenItemCount: Math.max(1, seenItemIds.length),
        stepSeq: currentStep.kind === "blocked" ? session.stepSeq : currentStep.stepSeq,
        onExit: handleExit,
      },
    };

    return (
      <div className="min-h-screen bg-ground paper flex flex-col">
        <ItemElementRenderer block={topBarBlock} />
        <main className="flex-1 flex items-center justify-center px-4 py-6">
          <SessionElementRenderer
            block={{
              id: "escalate-card",
              type: "feedback.escalate",
              props: {
                onTryEasier: () => advanceToStep(escalateState.queuedNextStep),
                onTakeBreak: handleExit,
              },
            }}
          />
        </main>
      </div>
    );
  }

  // Non-item steps: explanation, worked_example, blocked
  if (!isItemStep(currentStep)) {
    const topBarBlock: ItemSlotBlock<"item.top_bar"> = {
      id: "top-bar",
      type: "item.top_bar",
      props: {
        conceptId: activeConceptId ?? "",
        mode: session.mode,
        seenItemCount: Math.max(1, seenItemIds.length),
        stepSeq: currentStep.kind === "blocked" ? session.stepSeq : currentStep.stepSeq,
        onExit: handleExit,
      },
    };

    if (currentStep.kind === "blocked") {
      return (
        <div className="min-h-screen bg-ground paper flex flex-col">
          <ItemElementRenderer block={topBarBlock} />
          <main className="flex-1 flex items-center justify-center px-4 py-8">
            <Card
              tone="surface"
              padding="lg"
              className="w-full max-w-[460px] text-center space-y-4"
            >
              <div className="mx-auto w-20 h-20 rounded-full bg-tangerine-soft flex items-center justify-center">
                <Mascot mood="thinking" size={64} />
              </div>
              <h1 className="font-display font-bold text-[24px] text-ink">
                Let us try another step first
              </h1>
              <p className="font-body text-[16px] text-muted">{currentStep.reason}</p>
              <Button variant="primary" size="md" onClick={handleExit} className="w-full">
                Back to Home
              </Button>
            </Card>
          </main>
        </div>
      );
    }

    if (currentStep.kind === "explanation") {
      return (
        <div className="min-h-screen bg-ground paper flex flex-col">
          <ItemElementRenderer block={topBarBlock} />
          <main className="flex-1 max-w-[720px] w-full mx-auto px-4 py-6 flex flex-col gap-4">
            <SessionElementRenderer
              block={{
                id: `step-exp-${currentStep.stepSeq}`,
                type: "help.explanation",
                props: {
                  title: "Another way to see it",
                  body: currentStep.body,
                  visual: currentStep.visual,
                  ctaLabel: "Try it myself",
                  loading: isSubmitting,
                  onAction: () => void handleContinueAfterSupport(),
                },
              }}
            />
            {errorMsg ? (
              <Card tone="feedback" padding="md" className="!p-3">
                <p className="font-body text-[14px] font-semibold text-ink">{errorMsg}</p>
              </Card>
            ) : null}
          </main>
        </div>
      );
    }

    if (currentStep.kind === "worked_example") {
      return (
        <div className="min-h-screen bg-ground paper flex flex-col">
          <ItemElementRenderer block={topBarBlock} />
          <main className="flex-1 max-w-[720px] w-full mx-auto px-4 py-6 flex flex-col gap-4">
            <SessionElementRenderer
              block={{
                id: `step-we-${currentStep.stepSeq}`,
                type: "help.worked_example",
                props: {
                  title: "Here's one worked out",
                  steps: currentStep.steps,
                  result: currentStep.result,
                  ctaLabel: "Got it",
                  loading: isSubmitting,
                  onAction: () => void handleContinueAfterSupport(),
                },
              }}
            />
            {errorMsg ? (
              <Card tone="feedback" padding="md" className="!p-3">
                <p className="font-body text-[14px] font-semibold text-ink">{errorMsg}</p>
              </Card>
            ) : null}
          </main>
        </div>
      );
    }
  }

  // Non-item Screen steps (PREVIEW, EXPLAIN, WORKED_EXAMPLE, REFLECT, BREAK, CELEBRATE)
  if (currentStep.kind === "screen" && !activeItemFromStep) {
    const topBarBlock: ItemSlotBlock<"item.top_bar"> = {
      id: "screen-top-bar",
      type: "item.top_bar",
      props: {
        conceptId: activeConceptId ?? "",
        mode: session.mode,
        seenItemCount: Math.max(1, seenItemIds.length),
        stepSeq: currentStep.stepSeq,
        onExit: handleExit,
      },
    };

    const componentsWithoutDots = {
      ...currentStep.screen,
      components: currentStep.screen.components.filter((c) => c.c !== "progress.dots"),
    };
    const hasEmbeddedCta = currentStep.screen.components.some(
      (c) =>
        c.c === "explain.card" ||
        c.c === "explain.rephrase" ||
        c.c === "explain.refutation" ||
        c.c === "worked_example.stepper" ||
        c.c === "break.offer" ||
        c.c === "celebrate.moment" ||
        c.c === "summary.card",
    );

    return (
      <div className="min-h-screen bg-ground paper flex flex-col">
        <ItemElementRenderer block={topBarBlock} />
        <main className="flex-1 max-w-[720px] w-full mx-auto px-4 py-6 flex flex-col gap-4">
          <Screen
            screen={componentsWithoutDots}
            callbacks={{
              loading: isSubmitting,
              onContinue: () => void handleContinueAfterSupport(),
              onTakeBreak: handleExit,
              onBackHome: onSessionComplete ?? handleExit,
              onSwitchTopic: handleExit,
              onReflectConfidence: (val) => setReflectConfidence(val),
              onReflectHelpedMost: (opt) => {
                if (
                  opt === "picture" ||
                  opt === "everyday" ||
                  opt === "steps" ||
                  opt === "example" ||
                  opt === "hint"
                ) {
                  setReflectChoice(opt);
                }
              },
            }}
          />
          {!hasEmbeddedCta ? (
            <div>
              <Button
                variant="primary"
                size="lg"
                onClick={() => void handleContinueAfterSupport()}
                disabled={isSubmitting}
                data-testid="screen-continue-btn"
                className="w-full md:w-auto"
              >
                {isSubmitting ? "Loading..." : "Continue"}
              </Button>
            </div>
          ) : null}
          {errorMsg ? (
            <Card tone="feedback" padding="md" className="!p-3">
              <p className="font-body text-[14px] font-semibold text-ink">{errorMsg}</p>
            </Card>
          ) : null}
        </main>
      </div>
    );
  }

  // Active item step ("item", "feedback_then_retry", "clarify", or Screen with "item.card")
  const item = activeItemFromStep;
  if (!item || currentStep.kind === "blocked") return null;

  const isNotYetCollapsed = Boolean(notYetState);
  const showClarifyBanner = inlineFormatBanner === "clarify" || currentStep.kind === "clarify";
  const showNotSimplifiedBanner = inlineFormatBanner === "not_simplified";
  const itemScreenDisclosures = extractScreenComponents(currentStep).filter(
    (c) => c.c === "label.ai_made" || c.c === "button.dispute",
  );

  const topBarBlock: ItemSlotBlock<"item.top_bar"> = {
    id: `top-${currentStep.stepSeq}`,
    type: "item.top_bar",
    props: {
      conceptId: item.conceptId,
      mode: session.mode,
      seenItemCount: seenItemIds.length,
      stepSeq: currentStep.stepSeq,
      bossHits,
      onExit: handleExitClick,
    },
  };

  const questionCardBlock: ItemSlotBlock<"item.question_card"> = {
    id: `question-${item.id}`,
    type: "item.question_card",
    props: {
      item,
      preShownHint: currentStep.kind === "item" ? currentStep.preShownHint : undefined,
      compactPromptOnly: isNotYetCollapsed,
    },
  };

  const helpRowBlock: ItemSlotBlock<"item.help_row"> = {
    id: `help-${item.id}`,
    type: "item.help_row",
    props: {
      hidden: isBossMode || isNotYetCollapsed,
      loadingHelp: isLoadingHelp,
      menuOpen: anotherWayOpen,
      onToggleMenu: () => setAnotherWayOpen((prev) => !prev),
      onCloseMenu: () => setAnotherWayOpen(false),
      onRequestHint: handleRequestHint,
      onRequestAnotherWay: handleRequestAnotherWay,
      onRequestExample: handleRequestExample,
      allowAiRephrase: false,
    },
  };

  const answerPadBlock: ItemSlotBlock<"item.answer_pad"> = {
    id: `pad-${item.id}-${padResetNonce}`,
    type: "item.answer_pad",
    props: {
      padKey: `${item.id}:${padResetNonce}`,
      item,
      value: rawAnswer,
      onChange: (val) => {
        setRawAnswer(val);
        if (inlineFormatBanner) {
          setInlineFormatBanner(null);
        }
      },
      onSubmit: () => void handleSubmitAttempt(),
      disabled: isSubmitting || Boolean(correctBanner || bossResultState),
      isSubmitting,
    },
  };

  return (
    <div className="h-[100dvh] md:h-auto md:min-h-screen bg-ground paper flex flex-col overflow-hidden md:overflow-visible">
      <ItemElementRenderer block={topBarBlock} />

      <Dialog.Root open={bossExitPromptOpen} onOpenChange={setBossExitPromptOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] transition-opacity" />
          <Dialog.Content
            role="alertdialog"
            data-testid="boss-exit-confirm"
            onCloseAutoFocus={(event) => {
              const exitBtn = document.querySelector<HTMLButtonElement>(
                "[data-testid='session-exit-btn']",
              );
              if (exitBtn) {
                event.preventDefault();
                exitBtn.focus();
                requestAnimationFrame(() => exitBtn.focus());
              }
            }}
            className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-lg)] border-2 border-primary-tint bg-surface p-5 sm:p-6 shadow-[0_12px_32px_var(--sheet-shadow)] space-y-4 outline-none"
          >
            <div className="space-y-1.5">
              <Dialog.Title className="font-display text-[22px] font-bold text-ink leading-[1.2]">
                Leave boss battle?
              </Dialog.Title>
              <Dialog.Description className="font-body text-[15px] text-text leading-[1.45]">
                Leave the battle? Your answers so far still count.
              </Dialog.Description>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Button variant="quiet" size="md" onClick={() => setBossExitPromptOpen(false)}>
                Stay
              </Button>
              <Button variant="primary" size="md" onClick={handleExit}>
                Leave battle
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="flex-1 min-h-0 flex flex-col md:block max-w-[1160px] w-full mx-auto md:px-6 md:pt-4 md:pb-10">
        <div className="flex-1 min-h-0 flex flex-col md:flex-row md:items-start gap-3 md:gap-6">
          {/* Left column (mobile scrollable question/feedback region; desktop flex-[999_1_560px]) */}
          <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible px-4 md:px-0 pb-3 md:pb-0 md:flex-[999_1_560px] space-y-3 md:space-y-4">
            {itemScreenDisclosures.length > 0 && currentStep.kind === "screen" ? (
              <Screen
                screen={{
                  mood: currentStep.screen.mood,
                  components: itemScreenDisclosures,
                }}
              />
            ) : null}
            <ItemElementRenderer block={questionCardBlock} />
            <ItemElementRenderer block={helpRowBlock} />

            {/* Network or transport error banner */}
            {errorMsg ? (
              <Card tone="feedback" padding="md" role="status" aria-live="polite" className="!p-4">
                <p className="font-body text-[15px] font-semibold text-ink">{errorMsg}</p>
              </Card>
            ) : null}

            {notYetState ||
            correctBanner ||
            bossResultState ||
            activeHelp ||
            (fallbackFeedback && !notYetState && !correctBanner) ? (
              <div ref={feedbackScrollRef} className="space-y-3 md:space-y-4">
                {/* State 1: Not yet (collapses pad on mobile) */}
                {notYetState ? (
                  <SessionElementRenderer
                    block={{
                      id: `not-yet-${currentStep.stepSeq}`,
                      type: "feedback.not_yet",
                      props: {
                        misconceptionId: notYetState.misconceptionId,
                        hintSegments: notYetState.hintSegments,
                        fallbackMessage: notYetState.fallbackMessage,
                        fallbackText: notYetState.fallbackText,
                        previousAnswer: notYetState.previousAnswer,
                        hintRungUsed: hintRung,
                        loadingHelp: isLoadingHelp,
                        inlineHelpText: notYetState.inlineHelpText,
                        onTryAgain: () => setNotYetState(null),
                        onHintOrExample: handleNotYetHintOrExample,
                      },
                    }}
                  />
                ) : null}

                {/* State 5: Correct banner */}
                {correctBanner ? (
                  <SessionElementRenderer
                    block={{
                      id: `correct-${currentStep.stepSeq}`,
                      type: "feedback.correct",
                      props: {
                        assisted: correctBanner.assisted,
                        sparksAwarded: correctBanner.sparksAwarded,
                        onNext: () =>
                          finalizeAfterResolution(
                            correctBanner.nextStep,
                            correctBanner.sessionCompleted,
                          ),
                      },
                    }}
                  />
                ) : null}

                {/* Boss quick inline Hit! / Not yet feedback */}
                {bossResultState ? (
                  <SessionElementRenderer
                    block={{
                      id: `boss-res-${currentStep.stepSeq}`,
                      type: "feedback.boss_result",
                      props: {
                        hit: bossResultState.hit,
                        onNext: () => {
                          const next = bossResultState.nextStep;
                          const done = bossResultState.sessionCompleted;
                          setBossResultState(null);
                          finalizeAfterResolution(next, done);
                        },
                      },
                    }}
                  />
                ) : null}

                {/* Inline Hint / Explanation / Worked Example triggered from Help row */}
                {activeHelp ? (
                  activeHelp.kind === "worked_example" ? (
                    <SessionElementRenderer
                      block={{
                        id: "inline-worked-example",
                        type: "help.worked_example",
                        props: {
                          title: "Here's one worked out",
                          steps: (activeHelp.content as { steps?: RichTextDto[] })?.steps ?? [],
                          result: (activeHelp.content as { result?: RichTextDto })?.result ?? [
                            { t: "text", v: "Follow each step carefully." },
                          ],
                          ctaLabel: "Got it",
                          onAction: () => setActiveHelp(null),
                        },
                      }}
                    />
                  ) : activeHelp.kind === "explanation" ? (
                    <SessionElementRenderer
                      block={{
                        id: "inline-explanation",
                        type: "help.explanation",
                        props: {
                          title: "Another way to see it",
                          body: Array.isArray(activeHelp.content)
                            ? (activeHelp.content as RichTextDto)
                            : [{ t: "text", v: "Take another look." }],
                          ctaLabel: "Try it myself",
                          onAction: () => setActiveHelp(null),
                        },
                      }}
                    />
                  ) : (
                    <Card tone="surface" padding="md" className="!p-4 shadow-[0_2px_0_var(--line)]">
                      <p className="font-body text-[14px] font-bold text-primary-deep mb-1.5">
                        {activeHelp.title}
                      </p>
                      {Array.isArray(activeHelp.content) ? (
                        <div className="font-body text-[15px] text-ink leading-[1.45]">
                          <RichTextViewer segments={activeHelp.content as RichTextDto} />
                        </div>
                      ) : null}
                    </Card>
                  )
                ) : null}

                {/* Non-item fallback feedback */}
                {fallbackFeedback && !notYetState && !correctBanner ? (
                  <Card
                    tone="feedback"
                    padding="md"
                    role="status"
                    aria-live="polite"
                    className="!p-4"
                  >
                    <p className="font-body text-[15px] font-semibold text-ink">
                      {fallbackFeedback}
                    </p>
                  </Card>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Right column / Mobile docked keyboard (collapses on mobile when not_yet active) */}
          <div
            className={`shrink-0 w-full md:flex-[1_1_360px] md:max-w-[420px] space-y-2.5 ${
              isNotYetCollapsed ? "hidden md:block" : ""
            }`}
          >
            {showNotSimplifiedBanner ? (
              <div className="px-4 md:px-0">
                <SessionElementRenderer
                  block={{
                    id: "banner-not-simplified",
                    type: "feedback.not_simplified",
                    props: {},
                  }}
                />
              </div>
            ) : null}

            {showClarifyBanner ? (
              <div className="px-4 md:px-0">
                <SessionElementRenderer
                  block={{
                    id: "banner-clarify",
                    type: "feedback.clarify",
                    props: {},
                  }}
                />
              </div>
            ) : null}

            <ItemElementRenderer block={answerPadBlock} />
          </div>
        </div>
      </div>
    </div>
  );
}
