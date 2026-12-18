"use client";

import openTopicMessages from "@/messages/groups/openTopic.json";
import { messageText } from "@/components/common/message-text";
import { serverErrorText, type ApiErrorBody } from "@/components/common/server-error-text";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  CatalogOffer,
  CatalogSuggestionItem,
  CreateWorldResponse,
  LearnerLevel,
} from "@gaps/contracts";
import { fetchReadyNowOffers } from "@/components/worlds/ready-now";
// Zod-free subpath: the schema library stays off this route's first load (Session 10).
import { LEARNER_LEVEL_OPTIONS } from "@gaps/contracts/age";
import audienceMessages from "@/messages/groups/audience.json";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { ClassCodeEntryLazy } from "@/components/classes/ClassCodeEntryLazy";
import {
  CLASS_JOIN_COPY,
  fillTemplate,
  joinPathFor,
  takePendingClassCode,
} from "@/components/classes/class-join-helpers";
import type { WelcomePayload } from "@/components/welcome/welcome-helpers";
import { WELCOME_BASE_COPY as WELCOME_COPY } from "@/components/welcome/welcome-copy";
import { pickInitialLevel } from "@/components/welcome/welcome-level";
import { WelcomeAiStepLazy, WelcomeTopicStepLazy } from "@/components/welcome/WelcomeStepsLazy";
import type {
  SelectedWelcomeWorld,
  WelcomeSuggestionPick,
  WelcomeTopicMessage,
} from "@/components/welcome/WelcomeTopicStep";

// Only the message groups this file renders (student routes ship only these).
const messages = { audience: audienceMessages, openTopic: openTopicMessages };

type Step = "class" | "level" | "topic" | "ai";

export default function WelcomePage() {
  const router = useRouter();
  const [payload, setPayload] = useState<WelcomePayload | null>(null);
  const [suggestions, setSuggestions] = useState<readonly CatalogSuggestionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("level");

  const [selectedLevel, setSelectedLevel] = useState<LearnerLevel | null>(null);
  const [levelMessage, setLevelMessage] = useState<string | null>(null);
  const [joinedClassName, setJoinedClassName] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [customTopic, setCustomTopic] = useState("");
  const [selectedWorlds, setSelectedWorlds] = useState<readonly SelectedWelcomeWorld[]>([]);
  const [readyNow, setReadyNow] = useState<readonly CatalogOffer[]>([]);
  const [topicMessage, setTopicMessage] = useState<WelcomeTopicMessage | null>(null);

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
        if (res.status === 403) {
          const err = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
          if (err.error?.code === "ACCOUNT_DELETION_PENDING") {
            redirecting = true;
            router.replace("/account/restore");
            return;
          }
        }
        if (!res.ok) {
          throw new Error(WELCOME_COPY.genericError);
        }
        const json = (await res.json()) as WelcomePayload & { schoolFeaturesEnabled?: boolean };
        if (!active) return;
        if (json.student.onboardedAt !== null) {
          redirecting = true;
          router.replace("/home");
          return;
        }
        // A class code from /signup or a /join link: show its confirm card first (when school features are on).
        const schoolEnabled = json.schoolFeaturesEnabled !== false;
        const pendingCode = schoolEnabled && !json.student.cohortId ? takePendingClassCode() : null;
        if (pendingCode) {
          redirecting = true;
          router.replace(joinPathFor(pendingCode));
          return;
        }
        setPayload(json);
        setSuggestions(json.suggestions ?? []);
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

  const refreshSuggestionsForLevel = async (lvl: string) => {
    try {
      const sugRes = await fetch(`/api/v1/catalog/suggestions?level=${encodeURIComponent(lvl)}`);
      if (sugRes.ok) {
        const sugJson = (await sugRes.json()) as {
          suggestions?: CatalogSuggestionItem[];
          aiAllowed?: boolean;
        };
        if (Array.isArray(sugJson.suggestions)) {
          setSuggestions(sugJson.suggestions);
        }
      }
    } catch {
      // Retain existing suggestions on transient failure
    }
  };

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
      await refreshSuggestionsForLevel(selectedLevel);
      setStep("topic");
    } catch {
      setLevelMessage(WELCOME_COPY.genericError);
    } finally {
      setIsBusy(false);
    }
  };

  const finishWorldCreation = async (worldId: string) => {
    const completeRes = await fetch("/api/v1/welcome/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "world", worldId }),
    });
    if (completeRes.status === 401) {
      router.replace("/login");
      return;
    }
    if (!completeRes.ok) {
      setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
      return;
    }
    const json = (await completeRes.json()) as { ok?: boolean; redirectTo?: string };
    router.push(json.redirectTo ?? `/worlds/${encodeURIComponent(worldId)}`);
    router.refresh();
  };

  const handleToggleWorld = (world: SelectedWelcomeWorld) => {
    setTopicMessage(null);
    setSelectedWorlds((prev) => {
      if (prev.some((w) => w.key === world.key)) {
        return prev.filter((w) => w.key !== world.key);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), world];
      }
      return [...prev, world];
    });
  };

  const handleConfirmWorlds = async () => {
    if (isBusy || selectedWorlds.length === 0) return;
    setIsBusy(true);
    setTopicMessage(null);
    let firstWorldId: string | null = null;
    try {
      for (const item of selectedWorlds) {
        const bodyPayload =
          item.pick.kind === "course"
            ? { courseId: item.pick.courseId, origin: "first_run" as const }
            : { topicText: item.pick.topicText, origin: "first_run" as const };
        const res = await fetch("/api/v1/worlds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
        });
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { error?: ApiErrorBody } | null;
          setTopicMessage({
            text: serverErrorText(err?.error, WELCOME_COPY.genericError),
            retryable: false,
          });
          return;
        }
        const created = (await res.json()) as CreateWorldResponse;
        if (created.gated) {
          setTopicMessage({
            text: created.message,
            retryable: false,
            offerSolveWithMe: created.offerSolveWithMe,
            recommendations: created.recommendations ?? [],
          });
          return;
        }
        if (!firstWorldId) {
          firstWorldId = created.world.id;
        }
      }
      if (firstWorldId) {
        await finishWorldCreation(firstWorldId);
      }
    } catch {
      setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
    } finally {
      setIsBusy(false);
    }
  };

  /** `typed`: a "Ready now" topic picked for typed text (Session 15). */
  const handleSuggestionPick = async (
    item: WelcomeSuggestionPick,
    origin: "first_run" | "typed" = "first_run",
  ) => {
    if (isBusy) return;
    setIsBusy(true);
    setTopicMessage(null);
    try {
      const bodyPayload =
        item.kind === "course"
          ? { courseId: item.courseId, origin }
          : { topicText: item.topicText, origin: "first_run" as const };
      const res = await fetch("/api/v1/worlds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: ApiErrorBody } | null;
        setTopicMessage({
          text: serverErrorText(err?.error, WELCOME_COPY.genericError),
          retryable: false,
        });
        return;
      }
      const created = (await res.json()) as CreateWorldResponse;
      if (created.gated) {
        setTopicMessage({
          text: created.message,
          retryable: false,
          offerSolveWithMe: created.offerSolveWithMe,
          recommendations: created.recommendations ?? [],
        });
        return;
      }
      await finishWorldCreation(created.world.id);
    } catch {
      setTopicMessage({ text: WELCOME_COPY.genericError, retryable: true });
    } finally {
      setIsBusy(false);
    }
  };

  /** Catalog first (Session 15): topics already in Gaps are offered before anything is made. */
  const handleCustomTopicStart = async (skipCatalog = false) => {
    if (isBusy || customTopic.trim().length < 2) return;
    setIsBusy(true);
    setTopicMessage(null);
    try {
      if (!skipCatalog) {
        const offers = await fetchReadyNowOffers(customTopic.trim());
        if (offers.length > 0) {
          setReadyNow(offers);
          return;
        }
      }
      setReadyNow([]);
      const res = await fetch("/api/v1/worlds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topicText: customTopic.trim(),
          origin: "first_run",
          ...(skipCatalog ? { skipCatalog: true } : {}),
        }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: ApiErrorBody;
        } | null;
        setTopicMessage({
          text: serverErrorText(body?.error, WELCOME_COPY.genericError),
          retryable: false,
        });
        return;
      }

      const result = (await res.json()) as CreateWorldResponse;
      if (result.gated) {
        setTopicMessage({
          text: messageText(result.messageRef, messages, result.message),
          retryable: false,
          offerSolveWithMe: result.offerSolveWithMe,
          recommendations: result.recommendations ?? [],
        });
        return;
      }
      await finishWorldCreation(result.world.id);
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
          error?: ApiErrorBody;
        } | null;
        setTopicMessage({
          text: serverErrorText(body?.error, WELCOME_COPY.genericError),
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

  // canOptIn is false for learners added by their school; self-joined learners opt in themselves.
  const canShowAiStep = student.ai.canOptIn;
  const aiAllowed = student.ai.allowed;

  return (
    <div className="min-h-screen bg-ground paper flex flex-col">
      <header className="w-full max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <BrandLogo size={48} alt="" />
          <div>
            <span className="font-body text-xs font-bold uppercase tracking-wide text-primary">
              {WELCOME_COPY.eyebrow}
            </span>
            <p className="font-display font-bold text-base text-ink leading-tight">
              {student.audience === "adult"
                ? messages.audience.adultWelcomeGreeting.replace("{name}", student.displayName)
                : `Hi, ${student.displayName}`}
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
        {step === "class" && (
          <Card tone="surface" data-testid="welcome-step-class">
            <ClassCodeEntryLazy
              onJoined={(joined) => {
                setJoinedClassName(joined.name);
                setSelectedLevel(pickInitialLevel(student.learnerLevel, joined.grade));
                setStep("level");
              }}
              onNotNow={() => setStep("level")}
            />
          </Card>
        )}

        {step === "level" && (
          <Card tone="surface" data-testid="welcome-step-level" className="space-y-6">
            {joinedClassName && (
              <p role="status" className="font-body text-sm font-semibold text-primary-deep">
                {fillTemplate(CLASS_JOIN_COPY.joined, { className: joinedClassName })}
              </p>
            )}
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
                {(payload as { schoolFeaturesEnabled?: boolean } | null)?.schoolFeaturesEnabled !==
                  false &&
                  !student.cohortId &&
                  !joinedClassName && (
                    <Button
                      variant="text"
                      onClick={() => setStep("class")}
                      data-testid="welcome-have-class-code"
                    >
                      {CLASS_JOIN_COPY.haveCode}
                    </Button>
                  )}
              </div>
            </form>
          </Card>
        )}

        {step === "topic" && (
          <WelcomeTopicStepLazy
            adultVoice={student.audience === "adult"}
            aiAllowed={aiAllowed}
            catalogSearchOnly={student.ai.catalogSearchOnly === true}
            showAiPromptCard={canShowAiStep && !aiAllowed}
            isBusy={isBusy}
            suggestions={suggestions}
            selectedWorlds={selectedWorlds}
            topicMessage={topicMessage}
            customTopic={customTopic}
            onCustomTopicChange={(value) => {
              setCustomTopic(value);
              setReadyNow([]);
            }}
            readyNow={readyNow}
            onReadyNowPick={(courseId) =>
              void handleSuggestionPick({ kind: "course", courseId }, "typed")
            }
            onSomethingElse={() => void handleCustomTopicStart(true)}
            onBack={() => setStep("level")}
            onCustomTopicStart={() => void handleCustomTopicStart()}
            onSuggestionPick={(item) => void handleSuggestionPick(item)}
            onToggleWorld={handleToggleWorld}
            onConfirmWorlds={() => void handleConfirmWorlds()}
            onOpenSolve={() => void handleOpenSolveAfterSetup()}
            onOpenAiStep={() => {
              setTopicMessage(null);
              setStep("ai");
            }}
          />
        )}

        {step === "ai" && canShowAiStep && (
          <WelcomeAiStepLazy
            personalizationEligible={student.ai.personalizationEligible === true}
            dailyCallsLimit={student.ai.dailyCallsLimit}
            isBusy={isBusy}
            onDecision={(enabled) => void handleAiDecision(enabled)}
          />
        )}
      </main>
    </div>
  );
}
