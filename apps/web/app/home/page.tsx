"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { GapMapResponse, HomeDashboardResponse } from "@gaps/contracts";
import { Header } from "@/components/common/Header";
import { QuestCard } from "@/components/quest/QuestCard";
import { GapMap } from "@/components/gapmap/GapMap";

export default function HomePage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<HomeDashboardResponse | null>(null);
  const [gapMapData, setGapMapData] = useState<GapMapResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isConsentPending, setIsConsentPending] = useState(false);

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      setError(null);

      try {
        // Fetch home dashboard
        const homeRes = await fetch("/api/v1/home");
        if (homeRes.status === 401) {
          router.push("/login");
          return;
        }

        if (homeRes.status === 403) {
          const errData = await homeRes.json().catch(() => ({}));
          if (errData.error?.code === "CONSENT_REQUIRED") {
            setIsConsentPending(true);
            setIsLoading(false);
            return;
          }
        }

        if (!homeRes.ok) {
          throw new Error("Failed to load dashboard");
        }

        const homeJson: HomeDashboardResponse = await homeRes.json();
        setHomeData(homeJson);

        // Fetch GapMap data
        const gapRes = await fetch("/api/v1/gapmap");
        if (gapRes.ok) {
          const gapJson: GapMapResponse = await gapRes.json();
          setGapMapData(gapJson);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Error loading dashboard");
      } finally {
        setIsLoading(false);
      }
    }

    loadData();
  }, [router]);

  const handleStartSession = (
    conceptId?: string,
    mode: "learn" | "review" | "diagnostic" | "quick_check" | "quest" = "learn",
  ) => {
    const url = conceptId
      ? `/session?conceptId=${conceptId}&mode=${mode}`
      : `/session?mode=${mode}`;
    router.push(url);
  };

  const handleDismissComebackCard = async (cardId: string) => {
    try {
      await fetch(`/api/v1/comeback-cards/${cardId}/seen`, { method: "POST" });
      setHomeData((prev) =>
        prev
          ? {
              ...prev,
              recentComebackCard: null,
            }
          : prev,
      );
    } catch {
      // Ignore network errors
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface-2 flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-muted">Loading your learning map…</p>
        </div>
      </div>
    );
  }

  if (isConsentPending) {
    return (
      <div className="min-h-screen bg-surface-2 flex flex-col">
        <Header />
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-8 bg-surface rounded-3xl border border-line shadow-sm text-center space-y-5">
            <span className="text-4xl">📋</span>
            <h2 className="text-2xl font-extrabold text-ink">Parent Consent Needed</h2>
            <p className="text-sm text-text leading-relaxed">
              Your teacher is still setting things up for your class. Ask them about returning your
              Gaps parent consent form so you can start learning!
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => router.push("/login")}
                className="w-full py-3 bg-surface-2 hover:bg-line text-ink font-bold rounded-xl text-sm transition-colors"
              >
                Sign out or switch student
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (error || !homeData) {
    return (
      <div className="min-h-screen bg-surface-2 flex flex-col">
        <Header />
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-6 bg-surface rounded-3xl border border-line shadow-sm text-center space-y-4">
            <p className="text-sm font-bold text-ink">{error || "Could not load data"}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-primary text-white font-bold rounded-xl text-sm"
            >
              Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-2 flex flex-col">
      <Header
        displayName={homeData.student.displayName}
        sparksTotal={homeData.student.sparksTotal}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Reconnect / Resume Active Session Banner */}
        {homeData.activeSession && (
          <div className="rounded-2xl bg-gradient-to-r from-[#152743] to-[#1E3A5F] text-white p-5 sm:p-6 shadow-sm border border-[#285BAD]/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-xl shrink-0 shadow-inner">
                ⚡
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F2A93B]/20 border border-[#F2A93B]/40 text-xs font-extrabold tracking-wider uppercase text-[#F2A93B]">
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#F2A93B] animate-pulse"
                      aria-hidden="true"
                    />
                    Active Session
                  </span>
                </div>
                <h4 className="text-lg font-extrabold text-white tracking-tight">
                  Session in Progress
                </h4>
                <p className="text-sm text-slate-200">
                  You have an unfinished {homeData.activeSession.mode} session. Pick up right where
                  you left off!
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const active = homeData.activeSession!;
                if (active.mode === "lesson" && active.lessonId) {
                  router.push(`/lesson/${active.lessonId}`);
                  return;
                }
                router.push(`/session?sessionId=${active.id}&mode=${active.mode}`);
              }}
              className="bg-white text-[#152743] hover:bg-[#F2F6FB] font-extrabold text-sm px-5 min-h-11 rounded-xl shadow-xs transition-colors inline-flex items-center justify-center gap-2 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Resume Session →
            </button>
          </div>
        )}

        {/* Comeback Card Celebration Banner */}
        {homeData.recentComebackCard && (
          <div className="p-5 bg-gradient-to-r from-accent/15 via-primary/10 to-teal/15 border border-accent/40 rounded-3xl space-y-3 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-3xl">🎉</span>
                <div>
                  <span className="text-2xs font-extrabold text-accent-ink uppercase tracking-wider">
                    Comeback Card Unlocked!
                  </span>
                  <h3 className="font-extrabold text-ink text-base">
                    {homeData.recentComebackCard.message.headline}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleDismissComebackCard(homeData.recentComebackCard!.id)}
                className="text-muted hover:text-ink text-xs font-bold px-2 py-1"
              >
                ✕ Dismiss
              </button>
            </div>

            <p className="text-xs text-text leading-relaxed font-medium">
              {homeData.recentComebackCard.message.story}
            </p>

            <div className="flex items-center justify-between pt-1">
              <div className="text-2xs text-muted font-bold">
                Citing {homeData.recentComebackCard.pastAttemptIds.length} earlier attempts &{" "}
                {homeData.recentComebackCard.presentAttemptIds.length} verified mastery attempts.
              </div>
              <button
                type="button"
                onClick={() => handleDismissComebackCard(homeData.recentComebackCard!.id)}
                className="px-4 py-1.5 bg-primary text-white text-xs font-bold rounded-xl shadow-2xs hover:bg-primary-ink"
              >
                Celebrate!
              </button>
            </div>
          </div>
        )}

        {/* Retention / Warmup Review Due Banner */}
        {homeData.dueReviews.length > 0 && (
          <div className="p-4 bg-teal/10 border border-teal/40 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <span className="text-2xl">⏰</span>
              <div>
                <h4 className="font-extrabold text-ink text-sm">
                  Review Ready: {homeData.dueReviews[0]?.conceptTitle}
                </h4>
                <p className="text-xs text-muted">
                  Spaced review keeps your knowledge fresh and earns retention stars.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleStartSession(homeData.dueReviews[0]?.conceptId, "review")}
              className="px-4 py-2 bg-teal hover:bg-teal/90 text-white font-bold text-xs rounded-xl shadow-xs transition-colors"
            >
              Start Review Now →
            </button>
          </div>
        )}

        {/* Optional Quick Check & Just Start Onboarding Banner */}
        {homeData.focusConcept.status === "not_assessed" && (
          <div className="rounded-2xl bg-white border border-[#D5DFEA] shadow-xs p-6 sm:p-7">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#285BAD]/10 text-[#285BAD] text-xs font-extrabold uppercase tracking-wider mb-2.5">
                Getting Started
              </span>
              <h3 className="text-xl sm:text-2xl font-extrabold text-[#152743] tracking-tight">
                Welcome to Gaps! How would you like to begin?
              </h3>
              <p className="text-sm sm:text-base text-[#5B6C80] mt-1 max-w-2xl">
                Choose a quick 5-question check to find your starting point, or jump right into
                Parts of a whole.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
              {/* Option 1: Quick Check */}
              <div className="flex flex-col justify-between rounded-2xl border-2 border-[#285BAD]/25 bg-gradient-to-b from-[#F2F6FB]/70 to-white p-5 hover:border-[#285BAD]/50 transition-colors">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xl" aria-hidden="true">
                        🎯
                      </span>
                      <h4 className="text-base font-extrabold text-[#152743]">Quick Check</h4>
                    </div>
                    <span className="text-xs font-bold text-[#285BAD] bg-[#285BAD]/10 px-2.5 py-0.5 rounded-full shrink-0">
                      ~3 min · 5 questions
                    </span>
                  </div>
                  <p className="text-sm text-[#5B6C80] mt-1.5 mb-4">
                    5 quick questions to find your personalized starting level.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartSession(undefined, "quick_check")}
                  className="self-start min-h-11 px-5 rounded-xl bg-[#285BAD] hover:bg-[#18375A] text-white font-bold text-sm shadow-2xs transition-colors inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Start →
                </button>
              </div>

              {/* Option 2: Just Start */}
              <div className="flex flex-col justify-between rounded-2xl border border-[#D5DFEA] bg-white p-5 hover:border-[#285BAD]/30 transition-colors">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xl" aria-hidden="true">
                        🚀
                      </span>
                      <h4 className="text-base font-extrabold text-[#152743]">Just Start</h4>
                    </div>
                    <span className="text-xs font-bold text-[#248C7F] bg-[#248C7F]/10 px-2.5 py-0.5 rounded-full shrink-0">
                      Concept 1 · Guided
                    </span>
                  </div>
                  <p className="text-sm text-[#5B6C80] mt-1.5 mb-4">
                    Begin right away with concept 1: Parts of a whole.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartSession("MATH-FRAC-PART", "learn")}
                  className="self-start min-h-11 px-5 rounded-xl bg-[#F2F6FB] hover:bg-[#285BAD]/10 text-[#285BAD] border border-[#285BAD]/25 font-bold text-sm transition-colors inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Begin →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dashboard Top Row: Continue Learning Card & Daily Quest Card */}
        {(() => {
          const isDuplicateTitle =
            (homeData.focusConcept.title || "").trim().toLowerCase() ===
            (homeData.focusConcept.studentTitle || "").trim().toLowerCase();

          const statusConfig: Record<string, { label: string; icon: string }> = {
            not_assessed: { label: "Not explored yet", icon: "○" },
            needs_support: { label: "Let's work on this", icon: "▲" },
            developing: { label: "Getting there", icon: "•" },
            demonstrated: { label: "You can do this", icon: "✓" },
            retained: { label: "Locked in", icon: "★" },
          };

          const statusInfo = statusConfig[homeData.focusConcept.status] || {
            label: homeData.focusConcept.status.replace("_", " "),
            icon: "•",
          };

          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              {/* Continue Learning Target Card */}
              <div className="rounded-2xl bg-gradient-to-br from-[#285BAD] via-[#224E96] to-[#18375A] text-white p-6 sm:p-7 shadow-sm border border-[#18375A]/40 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-blue-100/90 bg-white/10 px-3 py-1 rounded-full">
                      Target Skill
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-xs border border-white/25 text-white text-xs font-bold tracking-wide"
                      data-status={homeData.focusConcept.status}
                      title={`Status: ${homeData.focusConcept.status.replace("_", " ")}`}
                    >
                      <span aria-hidden="true">{statusInfo.icon}</span>
                      <span>{statusInfo.label}</span>
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight">
                      {homeData.focusConcept.studentTitle}
                    </h2>
                    <p className="text-sm sm:text-base text-blue-100 font-medium">
                      {isDuplicateTitle
                        ? "Step-by-step adaptive practice"
                        : `${homeData.focusConcept.title} · Step-by-step adaptive practice`}
                    </p>
                  </div>
                </div>

                <div className="pt-6">
                  <button
                    type="button"
                    onClick={() => handleStartSession(homeData.focusConcept.id, "learn")}
                    className="w-full min-h-12 px-6 rounded-xl bg-white text-[#152743] hover:bg-[#F2F6FB] font-extrabold text-sm sm:text-base shadow-xs active:scale-98 transition-all inline-flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <span>Continue Learning</span>
                    <span aria-hidden="true">→</span>
                  </button>
                </div>

                {/* Secondary Actions Row */}
                <div className="mt-6 pt-4 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleStartSession(undefined, "diagnostic")}
                    className="min-h-11 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-bold transition-colors flex items-center justify-between gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full bg-[#248C7F] shrink-0"
                        aria-hidden="true"
                      />
                      <span>Diagnostic Check (Assess your fractions skills)</span>
                    </div>
                    <span className="text-blue-100 text-xs shrink-0" aria-hidden="true">
                      →
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStartSession(undefined, "quest")}
                    className="min-h-11 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-bold transition-colors flex items-center justify-between gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full bg-[#F2A93B] shrink-0"
                        aria-hidden="true"
                      />
                      <span>Daily Practice Sprint</span>
                    </div>
                    <span className="text-blue-100 text-xs shrink-0" aria-hidden="true">
                      →
                    </span>
                  </button>
                </div>
              </div>

              {/* Daily Quest Card */}
              <QuestCard
                quest={homeData.dailyQuest}
                onStartQuest={() => handleStartSession(undefined, "quest")}
              />
            </div>
          );
        })()}

        {/* GapMap Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-extrabold text-ink tracking-tight">GapMap</h2>
              <p className="text-xs text-muted">
                Your visual progress across all 14 fractions concepts. Tap any skill to view mastery
                evidence.
              </p>
            </div>
          </div>

          {gapMapData && (
            <GapMap
              data={gapMapData}
              onSelectConcept={(conceptId) => handleStartSession(conceptId, "learn")}
            />
          )}
        </div>
      </main>
    </div>
  );
}
