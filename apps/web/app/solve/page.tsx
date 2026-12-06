"use client";

import openTopicMessages from "@/messages/groups/openTopic.json";
import { messageText } from "@/components/common/message-text";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SOLVE_STARTER_PROMPTS } from "@gaps/content";
import type { MessageRef, SolveInitResponse, WorldsHomeResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { SolveChat } from "@/components/solve/SolveChat";
import solveMessages from "@/messages/groups/solve.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { solve: solveMessages, openTopic: openTopicMessages };

export default function SolvePage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingOnboarding, setIsCheckingOnboarding] = useState(true);
  const [solveResult, setSolveResult] = useState<SolveInitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // E4.2: a chat thread that a refused AI gate dropped to guided mode (with the model-off line
  // when the model is off, Session 10).
  const [chatGuided, setChatGuided] = useState(false);
  const [guidedNoticeRef, setGuidedNoticeRef] = useState<MessageRef | null>(null);

  useEffect(() => {
    let active = true;
    async function loadUser() {
      let redirecting = false;
      try {
        const res = await fetch("/api/v1/home");
        if (!active) return;
        if (res.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as WorldsHomeResponse;
          if (data.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          setHomeData(data);
        }
      } catch {
        // Ignore
      } finally {
        if (active && !redirecting) {
          setIsCheckingOnboarding(false);
        }
      }
    }
    loadUser();
    return () => {
      active = false;
    };
  }, [router]);

  const handleSolve = async (textToSolve?: string, preferredConceptId?: string) => {
    const text = textToSolve ?? inputText;
    if (!text.trim() && !preferredConceptId) return;

    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/v1/solve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.trim() || undefined,
          conceptId: preferredConceptId || undefined,
          problemType: "arithmetic",
        }),
      });

      if (!res.ok) {
        throw new Error("Unable to analyze question");
      }

      const data: SolveInitResponse = await res.json();
      setChatGuided(false);
      setGuidedNoticeRef(null);
      setSolveResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not find a matching topic");
    } finally {
      setIsLoading(false);
    }
  };

  const handleTryOneLikeIt = (conceptId: string) => {
    const worldId =
      homeData?.continue?.worldId ??
      homeData?.worlds.find((w) => w.status === "active")?.id ??
      homeData?.worlds[0]?.id;
    const wp = worldId ? `worldId=${encodeURIComponent(worldId)}&` : "";
    router.push(`/session?${wp}conceptId=${encodeURIComponent(conceptId)}&mode=learn`);
  };

  if (isCheckingOnboarding) {
    return (
      <div className="min-h-screen bg-ground flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-muted">Loading Solve with me…</p>
        </div>
      </div>
    );
  }

  return (
    <StudentShell
      displayName={homeData?.student.displayName}
      sparksTotal={homeData?.student.sparksTotal}
    >
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8 space-y-8">
        <div>
          <span className="font-body text-[13px] font-semibold text-primary">
            Step-by-step guide
          </span>
          <h1 className="font-display text-[28px] sm:text-[32px] font-bold text-ink leading-[1.15]">
            Solve with me
          </h1>
          <p className="font-body text-[15px] text-muted mt-1 leading-[1.45]">
            I&apos;ll guide you step by step. You do the working.
          </p>
        </div>

        {/* Question Input Card */}
        <div className="p-6 bg-surface rounded-[var(--radius-lg)] border border-line shadow-[0_2px_0_var(--line)] space-y-4">
          <label htmlFor="solve-input" className="block font-body text-[15px] font-bold text-ink">
            Type your question or problem
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="solve-input"
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSolve();
              }}
              placeholder="Write a question or paste a problem you want help with"
              className="flex-1 min-w-0 min-h-[46px] px-4 py-3 rounded-[var(--radius-sm)] border-2 border-line bg-surface-2 font-body text-[15px] text-ink placeholder:text-muted focus:border-primary font-medium ui-focus-ring"
            />
            <button
              type="button"
              disabled={isLoading || !inputText.trim()}
              onClick={() => handleSolve()}
              className="min-h-[46px] px-6 py-3 bg-primary hover:bg-primary-deep text-white font-body font-bold text-[15px] rounded-[var(--radius-md)] shadow-[0_3px_0_var(--primary-deep)] transition-colors disabled:opacity-50 cursor-pointer ui-focus-ring"
            >
              {isLoading ? "Thinking..." : "Help me start"}
            </button>
          </div>

          {error && <p className="font-body text-[14px] font-semibold text-orange-ink">{error}</p>}

          {/* Quick Preset Ideas */}
          <div className="space-y-2 pt-3 border-t border-line">
            <span className="font-body text-[13px] font-semibold text-muted">
              Or pick an example to explore:
            </span>
            <div className="flex flex-wrap gap-2">
              {SOLVE_STARTER_PROMPTS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setInputText(preset.text);
                    handleSolve(preset.text);
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] border border-line bg-surface-2 hover:bg-line font-body text-[13px] font-semibold text-ink transition-colors cursor-pointer ui-focus-ring"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Guided Solution View */}
        {solveResult && (
          <div className="p-6 bg-surface rounded-[var(--radius-lg)] border border-line shadow-[0_2px_0_var(--line)] space-y-6 animate-in fade-in duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-line">
              <div>
                <span className="font-body text-[13px] font-semibold text-primary">
                  Target Concept
                </span>
                <h3 className="font-display text-[20px] font-bold text-ink">
                  {solveResult.conceptTitle}
                </h3>
              </div>
              <span className="font-body text-[13px] font-semibold text-muted bg-surface-2 px-3 py-1 rounded-full border border-line">
                Guided walkthrough
              </span>
            </div>

            {solveResult.notice ? (
              <p className="font-body text-[15px] text-ink" data-testid="solve-notice">
                {messageText(solveResult.noticeRef, messages, solveResult.notice)}
              </p>
            ) : null}

            {solveResult.mode === "chat" && !chatGuided ? (
              <SolveChat
                threadId={solveResult.threadId}
                restated={solveResult.restated}
                onGuided={(noticeRef) => {
                  setGuidedNoticeRef(noticeRef);
                  setChatGuided(true);
                }}
                onRetype={() => {
                  setSolveResult(null);
                  document.getElementById("solve-input")?.focus();
                }}
              />
            ) : (
              <>
                {chatGuided ? (
                  <p className="font-body text-[14px] text-muted" data-testid="solve-guided-line">
                    {guidedNoticeRef
                      ? messageText(guidedNoticeRef, messages, messages.solve.chat.guidedNow)
                      : messages.solve.chat.guidedNow}
                  </p>
                ) : null}
                <div className="p-4 bg-primary-soft border border-primary-light rounded-[var(--radius-md)] space-y-2.5">
                  <span className="font-body text-[14px] font-bold text-primary-deep">
                    Visual Explanation
                  </span>
                  <div className="font-body text-[15px] text-ink leading-[1.45] font-medium">
                    {(() => {
                      const expComp = solveResult.initialStep.screen.components.find(
                        (c) => c.c === "explain.card",
                      );
                      const body = (expComp?.content as { body?: unknown } | undefined)?.body;
                      return Array.isArray(body) ? <RichTextViewer segments={body} /> : null;
                    })()}
                  </div>
                </div>
              </>
            )}

            <div className="p-5 bg-green-soft border border-green-line rounded-[var(--radius-md)] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h4 className="font-body font-bold text-ink text-[15px]">Ready to practise?</h4>
                <p className="font-body text-[14px] text-muted">
                  Try a question like this on your own.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleTryOneLikeIt(solveResult.conceptId)}
                className="min-h-[44px] px-5 py-2.5 bg-green-ink hover:bg-ink text-white font-body font-bold text-[14px] rounded-[var(--radius-md)] transition-colors cursor-pointer ui-focus-ring"
              >
                Try one like it
              </button>
            </div>
          </div>
        )}
      </main>
    </StudentShell>
  );
}
