"use client";

import openTopicMessages from "@/messages/groups/openTopic.json";
import { messageText } from "@/components/common/message-text";
import { serverErrorText, type ApiErrorBody } from "@/components/common/server-error-text";
import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  CatalogOffer,
  CatalogSuggestionItem,
  CreateWorldResponse,
  WorldsHomeResponse,
} from "@gaps/contracts";
import { ClassRemovedNotice } from "@/components/classes/ClassRemovedNotice";
import { joinPathFor, takePendingClassCode } from "@/components/classes/class-join-helpers";
import { StudentShell } from "@/components/common/StudentShell";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import audienceMessages from "@/messages/groups/audience.json";
import homeMessages from "@/messages/groups/home.json";
import { Mascot } from "@/components/ui/Mascot";
import { Sprinkles } from "@/components/ui/Sprinkles";
import { StatusChip } from "@/components/ui/StatusIcon";
import { NewWorldCard } from "@/components/worlds/NewWorldCard";
import { QuestSlotRow } from "@/components/worlds/QuestSlotRow";
import { ReadyNowOffers } from "@/components/worlds/ReadyNowOffers";
import { SuggestionRow } from "@/components/worlds/SuggestionRow";
import { WeekRhythmStrip } from "@/components/worlds/WeekRhythmStrip";
import { WorldCard } from "@/components/worlds/WorldCard";
import { WorldChip } from "@/components/worlds/WorldChip";
import { fetchReadyNowOffers } from "@/components/worlds/ready-now";
import { resolveWorldFocusSubtitle } from "@/components/worlds/world-tokens";

const ConsentPendingScreen = dynamic(
  () => import("@/components/common/ConsentPendingScreen").then((m) => m.ConsentPendingScreen),
  { ssr: false },
);

// Only the message groups this file renders (student routes ship only these).
const messages = { audience: audienceMessages, home: homeMessages, openTopic: openTopicMessages };

export default function HomePage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isConsentPending, setIsConsentPending] = useState(false);

  const [topicInput, setTopicInput] = useState("");
  // Session 15: "Ready now" offers for the typed text, shown before anything is generated.
  const [readyNow, setReadyNow] = useState<{
    text: string;
    offers: readonly CatalogOffer[];
  } | null>(null);
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [createMessage, setCreateMessage] = useState<{
    text: string;
    offerSolveWithMe?: boolean;
  } | null>(null);

  const refreshHome = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/home");
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as WorldsHomeResponse;
        setHomeData(json);
      }
    } catch {
      // Non-blocking background poll
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    let redirecting = false;

    async function initHome() {
      try {
        const res = await fetch("/api/v1/home");
        if (!active) return;
        if (res.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (res.status === 403) {
          const errData = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
          if (errData.error?.code === "CONSENT_REQUIRED") {
            setIsConsentPending(true);
            return;
          }
          if (errData.error?.code === "ACCOUNT_DELETION_PENDING") {
            redirecting = true;
            router.replace("/account/restore");
            return;
          }
        }
        if (!res.ok) {
          throw new Error("Could not load your home page.");
        }
        const json = (await res.json()) as WorldsHomeResponse & {
          schoolFeaturesEnabled?: boolean;
        };
        if (json.student.onboardedAt === null) {
          redirecting = true;
          router.replace("/welcome");
          return;
        }
        // Back from logging in to join a class: show the class confirm card (only when school features are on).
        const pendingCode = json.schoolFeaturesEnabled !== false ? takePendingClassCode() : null;
        if (pendingCode) {
          redirecting = true;
          router.replace(joinPathFor(pendingCode));
          return;
        }
        if (active) setHomeData(json);
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load your home page.");
        }
      } finally {
        if (active && !redirecting) setIsLoading(false);
      }
    }

    void initHome();
    return () => {
      active = false;
    };
  }, [router]);

  const hasPreparingWorld = Boolean(homeData?.worlds.some((w) => w.courseStatus === "preparing"));

  useEffect(() => {
    if (!hasPreparingWorld) return;
    const timer = window.setInterval(() => {
      void refreshHome();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [hasPreparingWorld, refreshHome]);

  // ai-notice-v2 one-time upgrade (INTELLIGENCE §A20.4). The server never marks it pending for
  // learners who are, or may be, under 13 (D-I3).
  const [updatingNotice, setUpdatingNotice] = useState(false);
  const handleAiNoticeV2 = async (accept: boolean) => {
    if (updatingNotice) return;
    setUpdatingNotice(true);
    try {
      await fetch("/api/v1/auth/ai-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accept ? { enabled: true } : { enabled: false, dismissUpgrade: true }),
      });
      await refreshHome();
    } finally {
      setUpdatingNotice(false);
    }
  };

  const handleDismissComebackCard = async (cardId: string) => {
    try {
      await fetch(`/api/v1/comeback-cards/${encodeURIComponent(cardId)}/seen`, {
        method: "POST",
      });
      setHomeData((prev) =>
        prev
          ? {
              ...prev,
              comebackCards: prev.comebackCards.filter((c) => c.id !== cardId),
            }
          : prev,
      );
    } catch {
      // Non-blocking dismiss
    }
  };

  const handleContinue = () => {
    const cont = homeData?.continue;
    if (!cont) {
      router.push("/worlds/new");
      return;
    }
    if (cont.activeSession) {
      const modeQuery = `mode=${encodeURIComponent(cont.activeSession.mode)}`;
      router.push(
        `/session?sessionId=${encodeURIComponent(cont.activeSession.id)}&worldId=${encodeURIComponent(cont.worldId)}&${modeQuery}`,
      );
      return;
    }
    const activeWorld = homeData?.worlds.find((w) => w.id === cont.worldId);
    const mode = (activeWorld?.reviewsDue ?? 0) > 0 ? "review" : "learn";
    const conceptQuery = cont.next?.conceptId
      ? `&conceptId=${encodeURIComponent(cont.next.conceptId)}`
      : "";
    router.push(`/session?worldId=${encodeURIComponent(cont.worldId)}&mode=${mode}${conceptQuery}`);
  };

  /** Posts a world; a typed topic first goes to "Ready now" (catalog first, Session 15). */
  const startTopicWorld = async (
    payload:
      | { topicText: string; origin: "typed"; skipCatalog?: boolean }
      | { courseId: string; origin: "typed" },
  ) => {
    setCreatingTopic(true);
    setCreateMessage(null);
    try {
      const res = await fetch("/api/v1/worlds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as CreateWorldResponse | { error?: ApiErrorBody };
      if (!res.ok || !("gated" in json)) {
        const msg = serverErrorText(
          "error" in json ? json.error : undefined,
          "Could not start this world right now.",
        );
        setCreateMessage({ text: msg });
        return;
      }
      if (json.gated) {
        setCreateMessage({
          text: messageText(json.messageRef, messages, json.message),
          offerSolveWithMe: json.offerSolveWithMe,
        });
        return;
      }
      setTopicInput("");
      setReadyNow(null);
      router.push(`/worlds/${encodeURIComponent(json.world.id)}`);
    } catch {
      setCreateMessage({ text: "Could not start this world right now." });
    } finally {
      setCreatingTopic(false);
    }
  };

  const handleCreateWorldFromTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = topicInput.trim();
    if (!trimmed || creatingTopic) return;
    setCreatingTopic(true);
    const offers = await fetchReadyNowOffers(trimmed);
    setCreatingTopic(false);
    if (offers.length > 0) {
      setCreateMessage(null);
      setReadyNow({ text: trimmed, offers });
      return;
    }
    await startTopicWorld({ topicText: trimmed, origin: "typed" });
  };

  const handleAddSuggestion = async (suggestion: CatalogSuggestionItem) => {
    if (creatingTopic) return;
    setCreatingTopic(true);
    setCreateMessage(null);
    try {
      const payload =
        suggestion.kind === "course"
          ? { courseId: suggestion.courseId, origin: "suggested" as const }
          : { topicText: suggestion.topicText, origin: "suggested" as const };
      const res = await fetch("/api/v1/worlds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as CreateWorldResponse | { error?: ApiErrorBody };
      if (!res.ok || !("gated" in json)) {
        const msg = serverErrorText(
          "error" in json ? json.error : undefined,
          "Could not add this suggestion.",
        );
        setCreateMessage({ text: msg });
        return;
      }
      if (json.gated) {
        setCreateMessage({
          text: messageText(json.messageRef, messages, json.message),
          offerSolveWithMe: json.offerSolveWithMe,
        });
        return;
      }
      router.push(`/worlds/${encodeURIComponent(json.world.id)}`);
    } catch {
      setCreateMessage({ text: "Could not add this suggestion." });
    } finally {
      setCreatingTopic(false);
    }
  };

  if (isLoading) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="font-body text-sm font-bold text-muted">Loading your worlds…</p>
          </div>
        </main>
      </StudentShell>
    );
  }

  if (isConsentPending) {
    return <ConsentPendingScreen />;
  }

  if (error || !homeData) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-6 bg-surface rounded-[var(--radius-lg)] border border-line text-center space-y-4">
            <p className="font-body text-sm font-bold text-ink">{error || "Could not load home"}</p>
            <Button variant="primary" size="md" onClick={() => window.location.reload()}>
              Retry
            </Button>
          </div>
        </main>
      </StudentShell>
    );
  }

  const cont = homeData.continue;
  const continueWorld = cont ? homeData.worlds.find((w) => w.id === cont.worldId) : undefined;
  const activeWorldsCount = homeData.worlds.filter((w) => w.status === "active").length;
  const quest = homeData.quest;
  const questCompletedCount = quest ? quest.slots.filter((s) => s.completed).length : 0;
  const questCompleted = quest
    ? quest.status === "completed" ||
      (quest.slots.length > 0 && questCompletedCount === quest.slots.length)
    : false;
  const showSuggestions =
    activeWorldsCount < 3 && Array.isArray(homeData.suggestions) && homeData.suggestions.length > 0;
  const dash = homeData.dashboard;
  const reviewsDueToday =
    dash?.reviewsDueToday ??
    homeData.worlds.reduce((sum, w) => sum + (w.status === "active" ? w.reviewsDue : 0), 0);
  const reviewTargetWorld =
    homeData.worlds.find((w) => w.status === "active" && w.reviewsDue > 0) ?? continueWorld;
  const streakAndTime = dash?.streakAndTime ?? {
    daysLearnedThisWeek: homeData.weekRhythm.filter((d) => d.active).length,
    bestRunDays: 0,
    minutesThisWeek: 0,
    lessonsFinished: 0,
  };
  const achievements = dash?.achievements ?? {
    sparksTotal: homeData.sparks.total,
    comebackCardsCount: homeData.comebackCards.length,
    recentWins: [],
    mistakesFixedCount: 0,
  };
  const continuePhaseLabel = cont?.resumePhase
    ? messages.home.phaseLabel.replace(
        "{phase}",
        messages.home.phaseNames[cont.resumePhase] ?? cont.resumePhase,
      )
    : null;

  return (
    <StudentShell
      displayName={homeData.student.displayName}
      sparksTotal={homeData.student.sparksTotal}
    >
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 pt-3 pb-6 md:px-6 md:py-7 space-y-6">
        <ClassRemovedNotice />
        {/* Greeting + Week Rhythm + Streak & Time */}
        <section aria-label={messages.home.streakTimeHeading} className="space-y-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <h1 className="sr-only md:not-sr-only font-display font-bold md:text-[36px] leading-[1.1] text-ink">
              {homeData.student.audience === "adult"
                ? messages.audience.adultHomeGreeting.replace(
                    "{name}",
                    homeData.student.displayName,
                  )
                : `Hi ${homeData.student.displayName}`}
            </h1>
            <WeekRhythmStrip days={homeData.weekRhythm} />
          </div>

          <div data-testid="home-streak-time" className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-[var(--radius-md)] bg-surface border border-line px-3 py-2.5">
              <span className="block font-body text-[12px] font-semibold text-muted">
                {messages.home.daysLearnedLabel}
              </span>
              <span className="font-display font-bold text-[18px] text-ink tabular-nums">
                {messages.home.daysOfSeven.replace(
                  "{count}",
                  String(streakAndTime.daysLearnedThisWeek),
                )}
              </span>
            </div>
            <div className="rounded-[var(--radius-md)] bg-surface border border-line px-3 py-2.5">
              <span className="block font-body text-[12px] font-semibold text-muted">
                {messages.home.bestRunLabel}
              </span>
              <span className="font-display font-bold text-[18px] text-ink tabular-nums">
                {streakAndTime.bestRunDays === 1
                  ? messages.home.dayUnitSingular
                  : messages.home.daysUnit.replace("{count}", String(streakAndTime.bestRunDays))}
              </span>
            </div>
            <div className="rounded-[var(--radius-md)] bg-surface border border-line px-3 py-2.5">
              <span className="block font-body text-[12px] font-semibold text-muted">
                {messages.home.minutesWeekLabel}
              </span>
              <span className="font-display font-bold text-[18px] text-ink tabular-nums">
                {messages.home.minutesUnit.replace(
                  "{count}",
                  String(streakAndTime.minutesThisWeek),
                )}
              </span>
            </div>
            <div className="rounded-[var(--radius-md)] bg-surface border border-line px-3 py-2.5">
              <span className="block font-body text-[12px] font-semibold text-muted">
                {messages.home.lessonsFinishedLabel}
              </span>
              <span className="font-display font-bold text-[18px] text-ink tabular-nums">
                {streakAndTime.lessonsFinished}
              </span>
            </div>
          </div>
        </section>

        {/* Hero row: Continue / Empty shelf + Reviews due today & Today's Quest */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-5 items-stretch">
          {cont ? (
            <Card
              tone="hero"
              padding="none"
              data-testid="home-continue-card"
              className="p-[18px] md:px-[28px] md:py-[24px] flex flex-col justify-between gap-4"
            >
              <Sprinkles />
              <div className="relative z-10 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <WorldChip
                    title={cont.worldTitle}
                    icon={cont.worldIcon}
                    colour={cont.worldColour}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    {continuePhaseLabel && (
                      <span
                        data-testid="home-continue-phase"
                        className="inline-flex items-center rounded-[var(--radius-xs)] bg-surface/90 border border-sky-lip px-2.5 py-0.5 font-body text-[12px] font-bold text-primary-deep"
                      >
                        {continuePhaseLabel}
                      </span>
                    )}
                    {cont.next?.status && <StatusChip status={cont.next.status} size={18} />}
                  </div>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <span className="block font-body text-[14px] font-semibold text-muted-on-sky">
                      {cont.activeSession ? "Session in progress" : "Pick up where you left off"}
                    </span>
                    <h2 className="font-display font-bold text-[26px] md:text-[34px] leading-[1.08] text-ink">
                      {cont.next?.studentTitle ?? cont.worldTitle}
                    </h2>
                    <p className="font-body text-[15px] text-muted-on-sky">
                      {resolveWorldFocusSubtitle({
                        status: cont.next?.status,
                        reviewsDue: continueWorld?.reviewsDue,
                        quickCheckDoneAt: continueWorld?.quickCheckDoneAt,
                      })}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <Mascot mood="cheer" size={60} />
                  </div>
                </div>
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={handleContinue}
                  data-testid="home-continue-btn"
                  className="w-full sm:w-auto sm:px-8"
                >
                  {cont.activeSession ? "Resume session" : "Continue"}
                </Button>
                <Link
                  href={`/worlds/${encodeURIComponent(cont.worldId)}`}
                  prefetch={false}
                  className="min-h-[44px] inline-flex items-center px-3 font-body text-[14px] font-bold text-primary-deep hover:underline ui-focus-ring rounded-[var(--radius-sm)]"
                >
                  Open world map
                </Link>
              </div>
            </Card>
          ) : (
            <Card
              tone="hero"
              padding="none"
              data-testid="home-empty-shelf"
              className="p-[20px] md:px-[28px] md:py-[24px] flex flex-col justify-between gap-4"
            >
              <Sprinkles />
              <div className="relative z-10 flex items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <h2 className="font-display font-bold text-[26px] md:text-[32px] leading-[1.1] text-ink">
                    {homeData.worlds.length === 0
                      ? "Start your first world"
                      : hasPreparingWorld
                        ? "Getting your world ready…"
                        : "Pick a world to continue"}
                  </h2>
                  <p className="font-body text-[15px] text-muted-on-sky max-w-lg">
                    Every topic becomes its own world with a map and calm practice steps.
                  </p>
                </div>
                <Mascot mood="happy" size={60} />
              </div>

              {homeData.aiAllowed && (
                <form
                  onSubmit={handleCreateWorldFromTopic}
                  className="relative z-10 space-y-2"
                  data-testid="home-topic-form"
                >
                  <label
                    htmlFor="home-topic-input"
                    className="block font-body text-[14px] font-bold text-ink"
                  >
                    What do you want to learn?
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="home-topic-input"
                      type="text"
                      value={topicInput}
                      onChange={(e) => {
                        setTopicInput(e.target.value);
                        setReadyNow(null);
                      }}
                      placeholder="Write any topic you want to learn"
                      className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-[var(--radius-sm)] border-2 border-sky-lip bg-surface font-body text-[15px] text-ink placeholder:text-muted ui-focus-ring"
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      size="md"
                      disabled={creatingTopic || topicInput.trim().length < 2}
                    >
                      {creatingTopic ? "Starting…" : "Start topic"}
                    </Button>
                  </div>
                </form>
              )}

              {readyNow && (
                <ReadyNowOffers
                  offers={readyNow.offers}
                  disabled={creatingTopic}
                  onPick={(offer) =>
                    void startTopicWorld({ courseId: offer.courseId, origin: "typed" })
                  }
                  onSomethingElse={() =>
                    void startTopicWorld({
                      topicText: readyNow.text,
                      origin: "typed",
                      skipCatalog: true,
                    })
                  }
                />
              )}
              {createMessage && (
                <div
                  role="status"
                  className="relative z-10 rounded-[var(--radius-md)] bg-surface border border-feedback-line p-3 space-y-1"
                >
                  <p className="font-body text-[14px] text-ink">{createMessage.text}</p>
                  {createMessage.offerSolveWithMe && (
                    <Link
                      href="/solve"
                      prefetch={false}
                      className="inline-flex min-h-[44px] items-center font-body text-[14px] font-bold text-primary hover:underline"
                    >
                      Try Solve with me
                    </Link>
                  )}
                </div>
              )}

              <div className="relative z-10 flex flex-wrap items-center gap-3">
                <Link
                  href="/worlds/new"
                  prefetch={false}
                  className="ui-btn-primary inline-flex items-center justify-center min-h-[48px] px-6 rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-focus-ring"
                >
                  Browse worlds
                </Link>
              </div>
            </Card>
          )}

          {/* Right column: Reviews due today + Today's Quest */}
          <div className="flex flex-col gap-4">
            <section
              aria-labelledby="home-reviews-heading"
              data-testid="home-reviews-due"
              className="rounded-[var(--radius-lg)] bg-surface border border-line p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <h2
                  id="home-reviews-heading"
                  className="font-display font-bold text-[18px] leading-[1.2] text-ink"
                >
                  {messages.home.reviewsHeading}
                </h2>
                <p className="mt-1 font-body text-[14px] text-muted tabular-nums">
                  {reviewsDueToday > 0
                    ? messages.home.reviewsDueCount.replace("{count}", String(reviewsDueToday))
                    : `${messages.home.reviewsAllCaughtUp}. ${messages.home.reviewsAllCaughtUpBody}`}
                </p>
              </div>
              {reviewsDueToday > 0 && reviewTargetWorld && (
                <Button
                  variant="secondary"
                  size="md"
                  className="shrink-0"
                  onClick={() =>
                    router.push(
                      `/session?worldId=${encodeURIComponent(reviewTargetWorld.id)}&mode=review`,
                    )
                  }
                  data-testid="home-reviews-start-btn"
                >
                  {messages.home.reviewsStartCta}
                </Button>
              )}
            </section>

            {/* Today's Quest Card */}
            <section
              aria-labelledby="home-quest-heading"
              className="flex-1 rounded-[var(--radius-lg)] bg-surface border border-line p-4 md:p-5 md:bg-honey-soft md:border-honey-lip/80 md:shadow-[0_6px_0_var(--honey-lip)] flex flex-col justify-between gap-4"
              data-testid="home-quest-card"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2
                      id="home-quest-heading"
                      className="font-display font-bold text-[20px] leading-[1.2] text-ink"
                    >
                      Today&apos;s quest
                    </h2>
                    <p className="mt-1 font-body tabular-nums text-[14px] text-muted">
                      {quest && quest.slots.length > 0
                        ? `${quest.slots.length} questions across your worlds. No rush.`
                        : "Add an active world to unlock today's quest."}
                    </p>
                  </div>

                  <span className="shrink-0 rounded-[var(--radius-xs)] bg-honey-soft md:bg-surface px-2.5 py-1 font-body tabular-nums text-[13px] font-bold text-honey-ink">
                    +20
                  </span>
                </div>

                {quest && quest.slots.length > 0 && (
                  <div className="space-y-2">
                    {quest.slots.map((slot) => (
                      <QuestSlotRow key={slot.slotId} slot={slot} />
                    ))}
                  </div>
                )}
              </div>

              {quest && quest.slots.length > 0 ? (
                <Button
                  variant="secondary"
                  size="md"
                  className="w-full"
                  disabled={questCompleted}
                  onClick={() => router.push("/session?mode=quest")}
                  data-testid="home-quest-btn"
                >
                  {questCompleted
                    ? "Done for today"
                    : questCompletedCount > 0
                      ? "Keep going"
                      : "Start quest"}
                </Button>
              ) : (
                <Link
                  href="/worlds/new"
                  prefetch={false}
                  className="ui-btn-secondary w-full inline-flex items-center justify-center min-h-[44px] rounded-[var(--radius-md)] font-body text-[14px] font-bold ui-focus-ring"
                >
                  Add a world
                </Link>
              )}
            </section>
          </div>
        </div>

        {homeData.aiNoticeUpgradePending ? (
          <Card
            tone="surface"
            className="w-full p-4 md:p-5 space-y-3"
            data-testid="home-ai-notice-v2"
          >
            <h2 className="font-display font-bold text-[18px] leading-tight text-ink">
              {messages.home.aiNoticeV2Heading}
            </h2>
            <p className="font-body text-sm text-text leading-relaxed">
              {messages.home.aiNoticeV2Body}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="primary"
                size="md"
                disabled={updatingNotice}
                onClick={() => void handleAiNoticeV2(true)}
                data-testid="home-ai-notice-v2-yes"
              >
                {messages.home.aiNoticeV2Yes}
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={updatingNotice}
                onClick={() => void handleAiNoticeV2(false)}
                data-testid="home-ai-notice-v2-later"
              >
                {messages.home.aiNoticeV2Later}
              </Button>
            </div>
          </Card>
        ) : null}

        {/* Unseen Comeback Cards */}
        {homeData.comebackCards.map((card) => (
          <Card
            key={card.id}
            tone="green"
            padding="none"
            className="w-full p-4 md:p-5"
            data-testid="comeback-card"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-[22px] leading-[1.2] text-green-ink">
                  That&apos;s a comeback!
                </h3>
                <p className="mt-1 font-body text-[15px] leading-[1.45] text-text">
                  {card.message.story || card.message.headline}
                </p>
              </div>
              <Button
                variant="text"
                className="self-start sm:self-center shrink-0"
                onClick={() => handleDismissComebackCard(card.id)}
              >
                Nice!
              </Button>
            </div>
          </Card>
        ))}

        {/* My Worlds Shelf */}
        <section aria-labelledby="home-worlds-heading" className="space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <h2
              id="home-worlds-heading"
              className="font-display font-bold text-[22px] md:text-[26px] text-ink"
            >
              My worlds
            </h2>
            <Link
              href="/worlds"
              prefetch={false}
              className="min-h-[44px] inline-flex items-center px-2 font-body text-[14px] font-bold text-primary hover:text-primary-deep ui-focus-ring rounded-[var(--radius-sm)]"
            >
              All worlds
            </Link>
          </div>

          <div
            data-testid="home-worlds-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {homeData.worlds.map((world) => (
              <WorldCard key={world.id} world={world} />
            ))}
            <NewWorldCard />
          </div>
        </section>

        {/* Milestones / Achievements */}
        <section
          aria-labelledby="home-achievements-heading"
          data-testid="home-achievements"
          className="space-y-3.5"
        >
          <h2
            id="home-achievements-heading"
            className="font-display font-bold text-[20px] md:text-[22px] text-ink"
          >
            {messages.home.achievementsHeading}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-[var(--radius-md)] bg-surface border border-line p-3.5">
              <span className="block font-body text-[13px] font-semibold text-muted">
                {messages.home.sparksLabel}
              </span>
              <span className="font-display font-bold text-[22px] text-ink tabular-nums">
                {achievements.sparksTotal}
              </span>
            </div>
            <div className="rounded-[var(--radius-md)] bg-surface border border-line p-3.5">
              <span className="block font-body text-[13px] font-semibold text-muted">
                {messages.home.comebackLabel}
              </span>
              <span className="font-display font-bold text-[22px] text-ink tabular-nums">
                {achievements.comebackCardsCount}
              </span>
            </div>
            <div className="rounded-[var(--radius-md)] bg-surface border border-line p-3.5">
              <span className="block font-body text-[13px] font-semibold text-muted">
                {messages.home.mistakesFixedLabel}
              </span>
              <span className="font-display font-bold text-[22px] text-ink tabular-nums">
                {achievements.mistakesFixedCount}
              </span>
            </div>
          </div>

          <div className="rounded-[var(--radius-md)] bg-surface border border-line p-4 space-y-2.5">
            <h3 className="font-body text-[14px] font-bold text-ink">
              {messages.home.recentWinsHeading}
            </h3>
            {achievements.recentWins.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {achievements.recentWins.map((win) => (
                  <li
                    key={win.conceptId}
                    className="rounded-[var(--radius-sm)] bg-green-soft border border-line px-3 py-1.5 font-body text-[13px] font-semibold text-green-ink"
                  >
                    {win.studentTitle}
                    {win.worldTitle ? ` — ${win.worldTitle}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="font-body text-[14px] text-muted">{messages.home.noRecentWinsYet}</p>
            )}
          </div>
        </section>

        {/* Suggested for you (when fewer than 3 active worlds) */}
        {showSuggestions && (
          <section
            aria-labelledby="home-suggestions-heading"
            className="space-y-3"
            data-testid="home-suggestions"
          >
            <h2
              id="home-suggestions-heading"
              className="font-display font-bold text-[20px] text-ink"
            >
              Suggested for you
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {homeData.suggestions!.map((suggestion) => (
                <SuggestionRow
                  key={suggestion.id}
                  suggestion={suggestion}
                  aiAllowed={homeData.aiAllowed}
                  disabled={creatingTopic}
                  onSelect={handleAddSuggestion}
                />
              ))}
            </div>
          </section>
        )}
      </main>
    </StudentShell>
  );
}
