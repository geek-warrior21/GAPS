"use client";

import { serverErrorText, type ApiErrorBody } from "@/components/common/server-error-text";
import React, { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  StartSessionResponse,
  WorldDetailResponse,
  WorldMapResponse,
  WorldsHomeResponse,
} from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import {
  bossCardScreen,
  resolveBossArtKey,
  wasBossPlayedTodayIst,
} from "@/components/play/play-helpers";
import { Screen } from "@/components/screen/Screen";
import { preloadScreenComponents } from "@/components/screen/registry-map";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { STATUS_LABELS, StatusIcon } from "@/components/ui/StatusIcon";
import { ConceptMap, WorldChip, WorldHeader } from "@/components/worlds";

export default function WorldDetailPage({ params }: { params: Promise<{ worldId: string }> }) {
  const { worldId } = use(params);
  const router = useRouter();

  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [detail, setDetail] = useState<WorldDetailResponse | null>(null);
  const [mapData, setMapData] = useState<WorldMapResponse | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshWorld = useCallback(async () => {
    try {
      const [detailRes, mapRes] = await Promise.all([
        fetch(`/api/v1/worlds/${encodeURIComponent(worldId)}`),
        fetch(`/api/v1/worlds/${encodeURIComponent(worldId)}/map`),
      ]);
      if (detailRes.ok) {
        setDetail((await detailRes.json()) as WorldDetailResponse);
      }
      if (mapRes.ok) {
        setMapData((await mapRes.json()) as WorldMapResponse);
      }
    } catch {
      // Non-blocking background poll
    }
  }, [worldId]);

  useEffect(() => {
    // Warm the card chunks while the page's data loads (not first-load JS).
    void preloadScreenComponents(["game.boss"]);
  }, []);

  useEffect(() => {
    let active = true;
    let redirecting = false;

    async function initWorld() {
      try {
        const [homeRes, detailRes, mapRes] = await Promise.all([
          fetch("/api/v1/home"),
          fetch(`/api/v1/worlds/${encodeURIComponent(worldId)}`),
          fetch(`/api/v1/worlds/${encodeURIComponent(worldId)}/map`),
        ]);
        if (!active) return;

        if (homeRes.status === 401 || detailRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as WorldsHomeResponse;
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          if (active) setHomeData(homeJson);
        }
        if (!detailRes.ok) {
          throw new Error(
            detailRes.status === 404 ? "This world could not be found." : "Could not load world.",
          );
        }
        const detailJson = (await detailRes.json()) as WorldDetailResponse;
        if (active) setDetail(detailJson);
        if (mapRes.ok && active) {
          setMapData((await mapRes.json()) as WorldMapResponse);
        }
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load world.");
        }
      } finally {
        if (active && !redirecting) setIsLoading(false);
      }
    }

    void initWorld();
    return () => {
      active = false;
    };
  }, [worldId, router]);

  const isPreparing = detail?.world.courseStatus === "preparing";

  useEffect(() => {
    if (!isPreparing) return;
    const timer = window.setInterval(() => {
      void refreshWorld();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [isPreparing, refreshWorld]);

  const handlePatchWorld = async (body: {
    pinned?: boolean;
    status?: "active" | "paused" | "archived";
  }) => {
    if (busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/worlds/${encodeURIComponent(worldId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError("Could not update this world.");
        return;
      }
      if (body.status === "archived") {
        router.push("/worlds");
        return;
      }
      await refreshWorld();
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartConcept = (conceptId: string) => {
    const mode = (detail?.world.reviewsDue ?? 0) > 0 ? "review" : "learn";
    router.push(
      `/session?worldId=${encodeURIComponent(worldId)}&conceptId=${encodeURIComponent(conceptId)}&mode=${mode}`,
    );
  };

  const handleContinue = () => {
    const next = detail?.continueStep;
    const mode = (detail?.world.reviewsDue ?? 0) > 0 ? "review" : "learn";
    const conceptPart = next?.conceptId ? `&conceptId=${encodeURIComponent(next.conceptId)}` : "";
    router.push(`/session?worldId=${encodeURIComponent(worldId)}&mode=${mode}${conceptPart}`);
  };

  const handleQuickCheck = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/worlds/${encodeURIComponent(worldId)}/quick-check`, {
        method: "POST",
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: ApiErrorBody };
        setError(serverErrorText(errData.error, "Could not start Quick Check."));
        return;
      }
      const data = (await res.json()) as StartSessionResponse;
      router.push(
        `/session?sessionId=${encodeURIComponent(data.session.id)}&mode=quick_check&worldId=${encodeURIComponent(worldId)}`,
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartBoss = async (unitId: string, bossWorldId: string) => {
    if (busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/bosses/${encodeURIComponent(unitId)}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ worldId: bossWorldId }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: ApiErrorBody };
        setError(serverErrorText(errData.error, "Could not start boss battle."));
        return;
      }
      const data = (await res.json()) as StartSessionResponse;
      router.push(
        `/session?sessionId=${encodeURIComponent(data.session.id)}&mode=boss&worldId=${encodeURIComponent(bossWorldId)}`,
      );
    } finally {
      setBusyAction(false);
    }
  };

  if (isLoading) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="font-body text-sm font-bold text-muted">Loading world…</p>
          </div>
        </main>
      </StudentShell>
    );
  }

  if (error && !detail) {
    return (
      <StudentShell
        displayName={homeData?.student.displayName}
        sparksTotal={homeData?.student.sparksTotal}
      >
        <main className="flex-1 max-w-2xl mx-auto px-4 py-10 space-y-4 text-center">
          <Card tone="surface" padding="lg" className="space-y-4">
            <p className="font-display font-bold text-[22px] text-ink">{error}</p>
            <Link
              href="/worlds"
              prefetch={false}
              className="ui-btn-primary inline-flex items-center justify-center min-h-[44px] px-5 rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-focus-ring"
            >
              Back to Worlds
            </Link>
          </Card>
        </main>
      </StudentShell>
    );
  }

  if (!detail) return null;

  return (
    <StudentShell
      displayName={homeData?.student.displayName}
      sparksTotal={homeData?.student.sparksTotal}
    >
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-6 py-5 md:py-8 space-y-7">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/worlds"
            prefetch={false}
            className="inline-flex min-h-[44px] items-center font-body text-[14px] font-bold text-primary hover:underline ui-focus-ring rounded-[var(--radius-sm)]"
          >
            All worlds
          </Link>
          <Link
            href="/map"
            prefetch={false}
            className="inline-flex min-h-[44px] items-center font-body text-[14px] font-bold text-muted hover:text-ink ui-focus-ring rounded-[var(--radius-sm)]"
          >
            See on My Map
          </Link>
        </div>

        {detail.world.status === "archived" && (
          <Card
            tone="surface"
            padding="md"
            className="flex flex-wrap items-center justify-between gap-3 border-2 border-line"
          >
            <div>
              <p className="font-body text-[15px] font-bold text-ink">
                This world is put away right now.
              </p>
              <p className="font-body text-[14px] text-muted">
                You can bring it back anytime. Your progress stays.
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              disabled={busyAction}
              onClick={() => handlePatchWorld({ status: "active" })}
            >
              Bring back
            </Button>
          </Card>
        )}

        {error && (
          <Card tone="feedback" padding="md" role="status">
            <p className="font-body text-[15px] font-semibold text-ink">{error}</p>
          </Card>
        )}

        <WorldHeader
          detail={detail}
          busyAction={busyAction}
          onContinue={handleContinue}
          onQuickCheck={handleQuickCheck}
          onTogglePin={() => handlePatchWorld({ pinned: !detail.world.pinned })}
          onTogglePause={() =>
            handlePatchWorld({
              status: detail.world.status === "paused" ? "active" : "paused",
            })
          }
          onToggleArchive={() => handlePatchWorld({ status: "archived" })}
        />

        {isPreparing ? (
          <Card tone="surface" padding="lg" className="text-center space-y-2">
            <div className="flex items-center justify-center gap-2 font-body text-[16px] font-bold text-ink">
              <span>Getting your world ready…</span>
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <span className="w-2 h-2 rounded-full bg-primary preparing-dot-1" />
                <span className="w-2 h-2 rounded-full bg-primary preparing-dot-2" />
                <span className="w-2 h-2 rounded-full bg-primary preparing-dot-3" />
              </span>
            </div>
            <p className="font-body text-[14px] text-muted">
              We&apos;ll put it here when it&apos;s ready.
            </p>
          </Card>
        ) : (
          <>
            {mapData && mapData.nodes.length > 0 && (
              <section aria-labelledby="world-map-heading" className="space-y-3">
                <h2
                  id="world-map-heading"
                  className="font-display font-bold text-[22px] text-ink leading-[1.2]"
                >
                  Concept map
                </h2>
                <ConceptMap map={mapData} onSelectConcept={handleStartConcept} />
              </section>
            )}

            {/* Units breakdown */}
            <section aria-labelledby="world-units-heading" className="space-y-4">
              <h2
                id="world-units-heading"
                className="font-display font-bold text-[22px] text-ink leading-[1.2]"
              >
                Units in this world
              </h2>

              <div className="space-y-4">
                {detail.units.map((unit) => (
                  <Card key={unit.id} tone="surface" padding="md" className="space-y-3">
                    <h3 className="font-display font-bold text-[18px] text-ink">{unit.title}</h3>
                    <ul className="divide-y divide-line/60">
                      {unit.concepts.map((concept) => (
                        <li
                          key={concept.id}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="pt-0.5 shrink-0">
                              <StatusIcon status={concept.status} size={18} aria-hidden />
                            </span>
                            <div className="min-w-0">
                              <p className="font-body text-[15px] font-semibold text-ink">
                                {concept.studentTitle}
                              </p>
                              <p className="font-body text-[13px] text-muted">
                                {STATUS_LABELS[concept.status]}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {concept.isBridge && (
                              <WorldChip
                                title="Connected skill"
                                icon="bridge"
                                colour="primary-mid"
                                size="sm"
                              />
                            )}
                            <Button
                              variant="quiet"
                              size="md"
                              className="!min-h-[44px] !px-3.5 !text-[14px]"
                              onClick={() => handleStartConcept(concept.id)}
                            >
                              {concept.status === "not_assessed" ? "Try this" : "Practice"}
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </Card>
                ))}
              </div>
            </section>

            {/* Bosses shown ONLY when this world has unit bosses */}
            {detail.bosses.length > 0 && (
              <section
                aria-labelledby="world-bosses-heading"
                className="space-y-3"
                data-testid="world-bosses-section"
              >
                <div className="space-y-1">
                  <h2
                    id="world-bosses-heading"
                    className="font-display font-bold text-[22px] text-ink leading-[1.2]"
                  >
                    Boss challenges
                  </h2>
                  <p className="font-body text-[14px] text-muted">
                    8 questions, no hints, no rush. Get 6 right to win.
                  </p>
                </div>
                <div className="space-y-3">
                  {detail.bosses.map((boss, idx) => (
                    <Screen
                      key={boss.unitId}
                      screen={bossCardScreen({
                        boss,
                        playedToday: wasBossPlayedTodayIst(boss),
                        artKey: resolveBossArtKey(boss.unitId, idx),
                      })}
                      callbacks={{ onStartBoss: handleStartBoss }}
                    />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </StudentShell>
  );
}
