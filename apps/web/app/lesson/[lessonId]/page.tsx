"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import type { LessonSessionResponse } from "@gaps/contracts";
import { LessonPlayer } from "@/components/lesson/LessonPlayer";

export default function LessonPage() {
  const params = useParams();
  const lessonId = params.lessonId as string;
  const router = useRouter();

  const [sessionData, setSessionData] = useState<LessonSessionResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!lessonId) return;
    let cancelled = false;

    async function startLesson() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;

      try {
        const meRes = await fetch("/api/v1/me");
        if (cancelled) return;
        if (meRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (meRes.ok) {
          const meJson = (await meRes.json()) as {
            user?: { role?: string; onboardedAt?: string | null };
          };
          if (meJson.user?.role === "student" && meJson.user.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
        }

        const res = await fetch(`/api/v1/lessons/${lessonId}/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        if (cancelled) return;

        if (res.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error?.message || "Could not load this lesson right now");
        }

        const data: LessonSessionResponse = await res.json();
        if (cancelled) return;
        setSessionData(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Error initializing lesson");
        }
      } finally {
        if (!cancelled && !redirecting) {
          setIsLoading(false);
        }
      }
    }

    startLesson();
    return () => {
      cancelled = true;
    };
  }, [lessonId, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-ground paper flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="font-body text-[15px] font-bold text-ink">Preparing interactive lesson…</p>
          <p className="font-body text-[14px] text-muted">Loading models and challenges</p>
        </div>
      </div>
    );
  }

  if (error || !sessionData) {
    return (
      <div className="min-h-screen bg-ground paper flex items-center justify-center p-4">
        <div className="max-w-md w-full p-6 bg-surface rounded-[28px] border border-line text-center space-y-4">
          <div className="w-12 h-12 rounded-[var(--radius-md)] bg-orange-soft text-orange-ink flex items-center justify-center mx-auto">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <circle cx="12" cy="16" r="0.6" fill="currentColor" />
            </svg>
          </div>
          <h2 className="font-display text-[20px] font-bold text-ink">Lesson could not load</h2>
          <p className="font-body text-[15px] text-muted leading-[1.45]">
            {error || "This lesson could not be opened just now."}
          </p>
          <div className="flex gap-2 justify-center pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 py-2 bg-primary text-white font-body font-bold rounded-[var(--radius-md)] text-[14px] cursor-pointer ui-focus-ring"
            >
              Try again
            </button>
            <Link
              href="/worlds"
              className="min-h-[44px] px-4 py-2 bg-surface-2 border border-line text-primary-deep font-body font-bold rounded-[var(--radius-md)] text-[14px] inline-flex items-center ui-focus-ring"
            >
              Back to Worlds
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <LessonPlayer initialData={sessionData} />;
}
