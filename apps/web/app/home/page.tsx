"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type {
  GapMapConceptNode,
  GapMapResponse,
  HomeDashboardResponse,
  WorldMapResponse,
  WorldsHomeResponse,
} from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { ConsentPendingScreen } from "@/components/common/ConsentPendingScreen";
import { RegisteredHomeBlock, WeekRhythmRow } from "@/components/home/block-registry";
import { buildFallbackWeekRhythm, buildHomeBlocks } from "@/components/home/home-helpers";
import { toLegacyGapMapResponse, toLegacyHomeDashboard } from "@/components/worlds/legacy-adapters";
import { Button } from "@/components/ui/Button";

const ConceptEvidenceModal = dynamic(
  () => import("@/components/gapmap/GapMap").then((mod) => mod.ConceptEvidenceModal),
  { ssr: false },
);

export default function HomePage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<HomeDashboardResponse | null>(null);
  const [gapMapData, setGapMapData] = useState<GapMapResponse | null>(null);
  const [selectedConcept, setSelectedConcept] = useState<GapMapConceptNode | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isConsentPending, setIsConsentPending] = useState(false);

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

        if (homeRes.status === 403) {
          const errData = await homeRes.json().catch(() => ({}));
          if (errData.error?.code === "CONSENT_REQUIRED") {
            setIsConsentPending(true);
            return;
          }
        }

        if (!homeRes.ok) {
          throw new Error("Could not load dashboard");
        }

        const homeJson: WorldsHomeResponse = await homeRes.json();
        if (homeJson.student.onboardedAt === null) {
          redirecting = true;
          router.replace("/welcome");
          return;
        }
        setHomeData(toLegacyHomeDashboard(homeJson));

        const targetWorldId =
          homeJson.continue?.worldId ??
          homeJson.worlds.find((w) => w.status === "active")?.id ??
          homeJson.worlds[0]?.id;

        if (targetWorldId) {
          const mapRes = await fetch(`/api/v1/worlds/${encodeURIComponent(targetWorldId)}/map`);
          if (mapRes.ok) {
            const mapJson: WorldMapResponse = await mapRes.json();
            setHomeData(toLegacyHomeDashboard(homeJson, mapJson));
            setGapMapData(toLegacyGapMapResponse(mapJson));
          }
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Error loading dashboard");
      } finally {
        if (!redirecting) setIsLoading(false);
      }
    }

    loadData();
  }, [router]);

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
      // Ignore network errors while dismissing comeback card
    }
  };

  const blocks = useMemo(
    () => (homeData ? buildHomeBlocks(homeData, gapMapData) : []),
    [homeData, gapMapData],
  );
  const weekDays = useMemo(() => (homeData ? buildFallbackWeekRhythm(homeData) : []), [homeData]);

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

  if (isConsentPending) {
    return <ConsentPendingScreen />;
  }

  if (error || !homeData) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-6 bg-surface rounded-[var(--radius-lg)] border border-line text-center space-y-4">
            <p className="font-body text-sm font-bold text-ink">{error || "Could not load data"}</p>
            <Button variant="primary" size="md" onClick={() => window.location.reload()}>
              Retry
            </Button>
          </div>
        </main>
      </StudentShell>
    );
  }

  return (
    <StudentShell
      displayName={homeData.student.displayName}
      sparksTotal={homeData.student.sparksTotal}
    >
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 pt-2 pb-4 md:px-6 md:py-7 space-y-3 md:space-y-6">
        {/* Greeting + single Week rhythm strip */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <h1 className="sr-only md:not-sr-only font-display font-bold text-[36px] leading-[1.1] text-ink">
            Hi {homeData.student.displayName}
          </h1>
          <WeekRhythmRow days={weekDays} />
        </div>

        {/* Registered Home Blocks */}
        <div className="flex flex-wrap gap-3 md:gap-6 items-stretch">
          {blocks.map((block) => (
            <RegisteredHomeBlock
              key={block.type}
              block={block}
              handlers={{
                onNavigate: (href) => router.push(href),
                onStartQuest: () => router.push("/session?mode=quest"),
                onDismissComeback: handleDismissComebackCard,
                onSelectConcept: (concept) => setSelectedConcept(concept),
              }}
            />
          ))}
        </div>

        {selectedConcept && gapMapData && (
          <ConceptEvidenceModal
            concept={selectedConcept}
            concepts={gapMapData.concepts}
            onClose={() => setSelectedConcept(null)}
            onSelectConcept={(conceptId) =>
              router.push(`/session?conceptId=${encodeURIComponent(conceptId)}&mode=learn`)
            }
          />
        )}
      </main>
    </StudentShell>
  );
}
