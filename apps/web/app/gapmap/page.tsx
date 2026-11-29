"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { GapMapResponse, WorldMapResponse, WorldsHomeResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { GapMap } from "@/components/gapmap/GapMap";
import { toLegacyGapMapResponse } from "@/components/worlds/legacy-adapters";

export default function GapMapPage() {
  const router = useRouter();
  const [gapMapData, setGapMapData] = useState<GapMapResponse | null>(null);
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [activeWorldId, setActiveWorldId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;
      try {
        const homeRes = await fetch("/api/v1/home");
        if (homeRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (!homeRes.ok) {
          throw new Error("Could not load Your Map right now.");
        }

        const homeJson: WorldsHomeResponse = await homeRes.json();
        if (homeJson.student.onboardedAt === null) {
          redirecting = true;
          router.replace("/welcome");
          return;
        }
        setHomeData(homeJson);

        const targetWorld =
          homeJson.worlds.find((w) => w.id === homeJson.continue?.worldId) ??
          homeJson.worlds.find((w) => w.status === "active") ??
          homeJson.worlds[0];

        if (!targetWorld) {
          setGapMapData(null);
          return;
        }

        setActiveWorldId(targetWorld.id);
        const mapRes = await fetch(`/api/v1/worlds/${encodeURIComponent(targetWorld.id)}/map`);
        if (mapRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (!mapRes.ok) {
          throw new Error("Could not load Your Map right now.");
        }
        const mapJson: WorldMapResponse = await mapRes.json();
        setGapMapData(toLegacyGapMapResponse(mapJson));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load Your Map right now.");
      } finally {
        if (!redirecting) setIsLoading(false);
      }
    }

    loadData();
  }, [router]);

  const handleSelectConcept = (conceptId: string) => {
    const worldParam = activeWorldId ? `worldId=${encodeURIComponent(activeWorldId)}&` : "";
    router.push(`/session?${worldParam}conceptId=${encodeURIComponent(conceptId)}&mode=learn`);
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
            Every node is a skill in your world. Tap one to see your evidence.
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
