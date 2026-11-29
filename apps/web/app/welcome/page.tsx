"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  LEARNER_LEVEL_OPTIONS,
  clampOpenTopicLevel,
  type LearnerLevel,
  type OpenLessonResponse,
} from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import {
  WELCOME_COPY,
  type WelcomePayload,
  type WelcomeSuggestionItem,
  formatAiDailyLimitLine,
  pickInitialLevel,
} from "@/components/welcome/welcome-helpers";

type Step = "level" | "topic" | "ai";

export default function WelcomePage() {
  const router = useRouter();
  const [payload, setPayload] = useState<WelcomePayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("level");

  const [selectedLevel, setSelectedLevel] = useState<LearnerLevel | null>(null);
  const [levelMessage, setLevelMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [customTopic, setCustomTopic] = useState("");
  const [clarify, setClarify] = useState<{ question: string; options: string[] } | null>(null);
  const [topicMessage, setTopicMessage] = useState<{
    text: string;
    retryable: boolean;
    offerSolveWithMe?: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function loadWelcome() {
      setIsLoading(true);
      setLoadError(null);
      let redirecting = false;
      try {
        const res = await fetch("/api/v1/welcome");
        if (!active) return;
        if (res.status === 401) {
          redirecting = true;
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          throw new Error(WELCOME_COPY.genericError);
        }
        const json = (await res.json()) as WelcomePayload;
        if (!active) return;
        if (json.student.onboardedAt !== null) {
          redirecting = true;
          router.replace("/home");
          return;
        }
        setPayload(json);
        const initialLevel = pickInitialLevel(json.student.learnerLevel, json.student.cohortGrade);
        setSelectedLevel(initialLevel);
      } catch (err: unknown) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : WELCOME_COPY.genericError);
        }
      } finally {
        if (active && !redirecting) {
          setIsLoading(false);
        }
      }
    }

    void loadWelcome();
    return () => {
      active = false;
    };
  }, [router]);

  const student = payload?.student ?? null;

  const handleSkip = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setTopicMessage(null);
    setLevelMessage(null);
    try {
      const res = await fetch("/api/v1/welcome/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "skip" }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
        return;
      }
      const json = (await res.json()) as { redirectTo?: string };
      router.push(json.redirectTo ?? "/home");
      router.refresh();
    } catch {
      setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
    } finally {
      setIsBusy(false);
    }
  };

  const handleLevelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (!selectedLevel) {
      setLevelMessage(WELCOME_COPY.levelMissing);
      return;
    }
    setIsBusy(true);
    setLevelMessage(null);
    try {
      const res = await fetch("/api/v1/welcome/level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ learnerLevel: selectedLevel }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setLevelMessage(WELCOME_COPY.genericError);
        return;
      }
      setPayload((prev) =>
        prev
          ? {
              ...prev,
              student: { ...prev.student, learnerLevel: selectedLevel },
            }
          : prev,
      );
      setStep("topic");
    } catch {
      setLevelMessage(WELCOME_COPY.genericError);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSuggestionPick = async (item: WelcomeSuggestionItem) => {
    if (isBusy || !item.available) return;
    setIsBusy(true);
    setTopicMessage(null);
    try {
      const res = await fetch("/api/v1/welcome/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "suggestion", suggestionId: item.id }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
        return;
      }
      const json = (await res.json()) as { ok: boolean; redirectTo?: string; message?: string };
      if (!json.ok || !json.redirectTo) {
        setTopicMessage({
          text: json.message ?? WELCOME_COPY.genericError,
          retryable: false,
        });
        return;
      }
      router.push(json.redirectTo);
      router.refresh();
    } catch {
      setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
    } finally {
      setIsBusy(false);
    }
  };

  const handleCustomTopicStart = async (clarification?: string) => {
    if (isBusy || customTopic.trim().length < 2) return;
    setIsBusy(true);
    setTopicMessage(null);
    try {
      const res = await fetch("/api/v1/open-lessons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: customTopic.trim(),
          level: clampOpenTopicLevel(selectedLevel ?? student?.learnerLevel),
          ...(clarification ? { clarification } : {}),
        }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setTopicMessage({
          text: body?.error?.message ?? WELCOME_COPY.genericError,
          retryable: false,
        });
        return;
      }

      const result = (await res.json()) as OpenLessonResponse;
      if (result.status === "ready") {
        const completeRes = await fetch("/api/v1/welcome/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "open_lesson", lessonId: result.lessonId }),
        });
        if (!completeRes.ok) {
          setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
          return;
        }
        router.push(`/lesson/${result.lessonId}`);
        router.refresh();
        return;
      }

      if (result.status === "needs_clarification") {
        setClarify({ question: result.question, options: result.options });
        return;
      }

      setClarify(null);
      setTopicMessage({
        text: result.message,
        retryable: result.retryable,
        offerSolveWithMe: result.offerSolveWithMe,
      });
    } catch {
      setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpenSolveAfterSetup = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      await fetch("/api/v1/welcome/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "skip" }),
      });
      router.push("/solve");
      router.refresh();
    } finally {
      setIsBusy(false);
    }
  };

  const handleAiDecision = async (enabled: boolean) => {
    if (isBusy) return;
    if (!enabled) {
      setStep("topic");
      return;
    }
    setIsBusy(true);
    setTopicMessage(null);
    try {
      const res = await fetch("/api/v1/auth/ai-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setTopicMessage({
          text: body?.error?.message ?? WELCOME_COPY.genericError,
          retryable: false,
        });
        setStep("topic");
        return;
      }
      const json = (await res.json()) as { status: WelcomePayload["student"] };
      setPayload((prev) =>
        prev
          ? {
              ...prev,
              student: {
                ...prev.student,
                ai: json.status.ai,
              },
            }
          : prev,
      );
      setStep("topic");
    } catch {
      setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
      setStep("topic");
    } finally {
      setIsBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-ground paper flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-muted">Setting up your space…</p>
        </div>
      </div>
    );
  }

  if (loadError || !payload || !student) {
    return (
      <div className="min-h-screen bg-ground paper flex items-center justify-center p-4">
        <Card tone="feedback" className="max-w-md w-full space-y-4">
          <p className="text-sm font-semibold text-orange-ink">
            {loadError ?? WELCOME_COPY.genericError}
          </p>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            {WELCOME_COPY.retryButton}
          </Button>
        </Card>
      </div>
    );
  }

  const canShowAiStep = student.cohortId === null && student.ai.canOptIn;

  return (
    <div className="min-h-screen bg-ground paper flex flex-col">
      <header className="w-full max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Mascot size={48} />
          <div>
            <span className="font-body text-xs font-bold uppercase tracking-wide text-primary">
              {WELCOME_COPY.eyebrow}
            </span>
            <p className="font-display font-bold text-base text-ink leading-tight">
              Hi, {student.displayName}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="welcome-skip"
          disabled={isBusy}
          onClick={() => void handleSkip()}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-line bg-surface hover:bg-surface-2 font-body text-sm font-bold text-ink transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
        >
          {WELCOME_COPY.skipButton}
        </button>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {step === "level" && (
          <Card tone="surface" data-testid="welcome-step-level" className="space-y-6">
            <div className="space-y-2">
              <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-[1.12] text-ink">
                {WELCOME_COPY.levelHeading}
              </h1>
              <p className="font-body text-sm sm:text-base text-muted">
                {WELCOME_COPY.levelSubheading}
              </p>
            </div>

            <form onSubmit={handleLevelSubmit} className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {LEARNER_LEVEL_OPTIONS.map((opt) => {
                  const selected = selectedLevel === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`welcome-level-option-${opt.value}`}
                      aria-pressed={selected}
                      onClick={() => {
                        setSelectedLevel(opt.value);
                        setLevelMessage(null);
                      }}
                      className={`min-h-[52px] px-4 py-3 rounded-2xl border-2 font-body text-sm sm:text-base font-bold text-left transition-colors cursor-pointer ui-focus-ring ${
                        selected
                          ? "border-primary bg-primary/10 text-ink"
                          : "border-line bg-surface-2 hover:border-primary/50 text-text"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {levelMessage && (
                <p role="alert" className="font-body text-sm font-semibold text-orange-ink">
                  {levelMessage}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={isBusy}
                  data-testid="welcome-level-continue"
                >
                  {isBusy ? WELCOME_COPY.savingLevel : WELCOME_COPY.levelContinue}
                </Button>
              </div>
            </form>
          </Card>
        )}

        {step === "topic" && (
          <div data-testid="welcome-step-topic" className="space-y-6">
            <Card tone="surface" className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-[1.12] text-ink">
                    {WELCOME_COPY.topicHeading}
                  </h1>
                  <p className="font-body text-sm sm:text-base text-muted">
                    {student.ai.openTopicAvailable
                      ? WELCOME_COPY.topicSubheadingWithAi
                      : WELCOME_COPY.topicSubheading}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setStep("level")}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-line bg-surface-2 hover:bg-line font-body text-xs sm:text-sm font-bold text-ink cursor-pointer ui-focus-ring"
                >
                  {WELCOME_COPY.backToLevel}
                </button>
              </div>

              {student.ai.openTopicAvailable && (
                <div className="space-y-4 pt-2">
                  <form
                    className="flex flex-col sm:flex-row gap-3 sm:items-end"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setClarify(null);
                      void handleCustomTopicStart();
                    }}
                  >
                    <label className="flex-1 space-y-1.5">
                      <span className="font-body text-sm font-semibold text-ink">
                        {WELCOME_COPY.customTopicLabel}
                      </span>
                      <input
                        type="text"
                        data-testid="welcome-topic-input"
                        value={customTopic}
                        maxLength={120}
                        onChange={(e) => {
                          setCustomTopic(e.target.value);
                          setClarify(null);
                        }}
                        placeholder={WELCOME_COPY.customTopicPlaceholder}
                        className="w-full min-h-[48px] px-4 py-3 bg-surface-2 border-2 border-line rounded-xl text-ink font-body font-bold text-base focus:border-primary ui-focus-ring"
                      />
                    </label>
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      disabled={isBusy || customTopic.trim().length < 2}
                      data-testid="welcome-topic-submit"
                    >
                      {isBusy ? WELCOME_COPY.customTopicStarting : WELCOME_COPY.customTopicSubmit}
                    </Button>
                  </form>

                  {clarify && (
                    <div
                      data-testid="welcome-topic-clarify"
                      className="p-4 bg-surface-2 rounded-2xl border border-line space-y-3"
                    >
                      <p className="font-body text-sm font-bold text-ink">{clarify.question}</p>
                      <div className="flex flex-wrap gap-2">
                        {clarify.options.map((option) => (
                          <button
                            key={option}
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCustomTopicStart(option)}
                            className="min-h-[44px] px-4 py-2 bg-surface hover:bg-primary/10 text-ink border border-line rounded-xl text-sm font-bold cursor-pointer ui-focus-ring"
                          >
                            {option}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {topicMessage && (
                <div
                  data-testid="welcome-topic-message"
                  role="status"
                  className="p-4 bg-feedback-bg border border-feedback-line text-orange-ink rounded-2xl text-sm font-bold flex flex-wrap items-center justify-between gap-3"
                >
                  <span>{topicMessage.text}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {topicMessage.offerSolveWithMe && (
                      <Button
                        variant="primary"
                        size="md"
                        disabled={isBusy}
                        onClick={() => void handleOpenSolveAfterSetup()}
                      >
                        {WELCOME_COPY.openSolveButton}
                      </Button>
                    )}
                    {topicMessage.retryable && (
                      <Button
                        variant="secondary"
                        size="md"
                        disabled={isBusy}
                        onClick={() => void handleCustomTopicStart()}
                      >
                        {WELCOME_COPY.retryButton}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                {payload.suggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`welcome-suggestion-${item.id}`}
                    disabled={isBusy || !item.available}
                    onClick={() => void handleSuggestionPick(item)}
                    className="min-h-[104px] p-4 rounded-2xl border-2 border-line bg-surface-2 hover:border-primary text-left flex flex-col justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                  >
                    <div className="space-y-1">
                      <span className="inline-block font-body text-xs font-bold text-primary uppercase tracking-wide">
                        {item.subject}
                      </span>
                      <h2 className="font-display font-bold text-lg text-ink leading-snug">
                        {item.label}
                      </h2>
                    </div>
                    <p className="font-body text-xs text-muted">Ready starter lesson</p>
                  </button>
                ))}
              </div>
            </Card>

            {canShowAiStep && !student.ai.allowed && student.ai.openTopicEntryEnabled && (
              <Card tone="honey" className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 max-w-xl">
                  <h2 className="font-display font-bold text-lg text-ink">
                    {WELCOME_COPY.aiPromptCardHeading}
                  </h2>
                  <p className="font-body text-sm text-text">{WELCOME_COPY.aiPromptCardBody}</p>
                </div>
                <Button
                  variant="secondary"
                  size="md"
                  disabled={isBusy}
                  onClick={() => {
                    setTopicMessage(null);
                    setStep("ai");
                  }}
                  data-testid="welcome-open-ai-step"
                >
                  {WELCOME_COPY.aiPromptCardButton}
                </Button>
              </Card>
            )}
          </div>
        )}

        {step === "ai" && canShowAiStep && (
          <Card tone="surface" data-testid="welcome-step-ai" className="space-y-6">
            <div className="space-y-2">
              <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-[1.12] text-ink">
                {WELCOME_COPY.aiStepHeading}
              </h1>
              <p className="font-body text-sm sm:text-base text-text leading-relaxed">
                {WELCOME_COPY.aiStepLead}
              </p>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-surface-2 border border-line space-y-3">
              <p className="font-body text-sm text-ink leading-relaxed">
                {WELCOME_COPY.aiStepWhatSent}
              </p>
              <p className="font-body text-sm font-semibold text-text leading-relaxed">
                {WELCOME_COPY.aiStepControlHeading}{" "}
                {formatAiDailyLimitLine(student.ai.dailyCallsLimit)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                size="lg"
                disabled={isBusy}
                onClick={() => void handleAiDecision(true)}
                data-testid="welcome-ai-yes"
              >
                {isBusy ? WELCOME_COPY.aiSaving : WELCOME_COPY.aiStepYes}
              </Button>
              <Button
                variant="quiet"
                size="md"
                disabled={isBusy}
                onClick={() => void handleAiDecision(false)}
                data-testid="welcome-ai-no"
              >
                {WELCOME_COPY.aiStepNo}
              </Button>
            </div>
          </Card>
        )}
      </main>
    </div>
  );
}
