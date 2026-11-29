"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { GapMapResponse, HomeDashboardResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { GapMap } from "@/components/gapmap/GapMap";

export default function GapMapPage() {
  const router = useRouter();
  const [gapMapData, setGapMapData] = useState<GapMapResponse | null>(null);
  const [homeData, setHomeData] = useState<HomeDashboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;
      try {
        const [homeRes, gapRes] = await Promise.all([
          fetch("/api/v1/home"),
          fetch("/api/v1/gapmap"),
        ]);

        if (homeRes.status === 401 || gapRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }

        if (homeRes.ok) {
          const homeJson: HomeDashboardResponse = await homeRes.json();
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          setHomeData(homeJson);
        }

        if (!gapRes.ok) {
          throw new Error("Could not load Your GapMap right now.");
        }

        const gapJson: GapMapResponse = await gapRes.json();
        setGapMapData(gapJson);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load Your GapMap right now.");
      } finally {
        if (!redirecting) setIsLoading(false);
      }
    }

    loadData();
  }, [router]);

  const handleSelectConcept = (conceptId: string) => {
    router.push(`/session?conceptId=${encodeURIComponent(conceptId)}&mode=learn`);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-ground flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="font-body text-sm font-bold text-muted">Loading your learning map…</p>
        </div>
      </div>
    );
  }

  return (
    <StudentShell
      displayName={homeData?.student.displayName}
      sparksTotal={homeData?.student.sparksTotal}
    >
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 py-5 md:px-6 md:py-7 space-y-4">
        <header>
          <h1 className="font-display font-bold text-[28px] md:text-[36px] leading-[1.1] text-ink">
            Your GapMap
          </h1>
          <p className="mt-1.5 font-body text-[15px] md:text-[16px] text-muted">
            Every dot is a fraction skill. Tap one to see why it looks that way.
          </p>
        </header>

        {error && (
          <div className="bg-feedback-bg border-2 border-feedback-line text-orange-ink rounded-[var(--radius-lg)] p-4 font-body text-sm font-semibold">
            {error}
          </div>
        )}

        {gapMapData && <GapMap data={gapMapData} onSelectConcept={handleSelectConcept} />}
      </main>
    </StudentShell>
  );
}
