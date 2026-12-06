"use client";

import { serverErrorText, type ApiErrorBody } from "@/components/common/server-error-text";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { QuestDto, UnitBossInfoDto, WorldsHomeResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { Card } from "@/components/ui/Card";
import { SparksStar } from "@/components/ui/SparksStar";
import {
  buildPlayBlocks,
  playBlockScreen,
  type BossWorldMeta,
} from "@/components/play/play-helpers";
import { SparksMilestoneCard } from "@/components/play/SparksMilestoneCard";
import { Screen } from "@/components/screen/Screen";
import { preloadScreenComponents } from "@/components/screen/registry-map";

export default function PlayPage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [quest, setQuest] = useState<QuestDto | null>(null);
  const [bosses, setBosses] = useState<UnitBossInfoDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Warm the card chunks while the page's data loads (not first-load JS).
    void preloadScreenComponents(["game.quest_slot", "game.boss"]);
  }, []);

  useEffect(() => {
    let active = true;

    async function loadPlayData() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;
      try {
        const [homeRes, questRes] = await Promise.all([
          fetch("/api/v1/home"),
          fetch("/api/v1/quests/today"),
        ]);
        if (!active) return;

        if (homeRes.status === 401 || questRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }

        let targetWorldIds: string[] = [];
        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as WorldsHomeResponse;
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          if (active) setHomeData(homeJson);
          targetWorldIds = homeJson.worlds.filter((w) => w.status === "active").map((w) => w.id);
        }

        if (questRes.ok) {
          const questJson = (await questRes.json()) as { quest?: QuestDto | null };
          if (active && questJson.quest) setQuest(questJson.quest);
        }

        if (targetWorldIds.length > 0) {
          const bossResponses = await Promise.all(
            targetWorldIds.map(async (wid) => {
              const r = await fetch(`/api/v1/worlds/${encodeURIComponent(wid)}/bosses`);
              if (!r.ok) return [] as UnitBossInfoDto[];
              const json = (await r.json()) as { bosses?: UnitBossInfoDto[] };
              return json.bosses ?? [];
            }),
          );
          if (active) {
            setBosses(bossResponses.flat());
          }
        }
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load challenges.");
        }
      } finally {
        if (active && !redirecting) setIsLoading(false);
      }
    }

    void loadPlayData();
    return () => {
      active = false;
    };
  }, [router]);

  const handleStartQuest = () => {
    router.push("/session?mode=quest");
  };

  const handleStartBoss = async (unitId: string, worldId: string) => {
    try {
      const res = await fetch(`/api/v1/bosses/${encodeURIComponent(unitId)}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ worldId }),
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: ApiErrorBody };
        setError(serverErrorText(errData.error, "Could not start boss challenge."));
        return;
      }
      const data = (await res.json()) as { session: { id: string } };
      router.push(
        `/session?sessionId=${encodeURIComponent(data.session.id)}&mode=boss&worldId=${encodeURIComponent(worldId)}`,
      );
    } catch {
      setError("Could not start boss challenge.");
    }
  };

  const worldMetaById = useMemo(() => {
    const map: Record<string, BossWorldMeta> = {};
    for (const w of homeData?.worlds ?? []) {
      map[w.id] = {
        id: w.id,
        title: w.title,
        icon: w.icon,
        colour: w.colour,
      };
    }
    return map;
  }, [homeData?.worlds]);

  const effectiveQuest = quest ?? homeData?.quest ?? null;
  const sparksTotal = homeData?.student.sparksTotal ?? 0;
  const blocks = useMemo(
    () => buildPlayBlocks(effectiveQuest, bosses, new Date(), worldMetaById),
    [effectiveQuest, bosses, worldMetaById],
  );
  const questBlocks = blocks.filter((b) => b.type === "game.quest_slot");
  const bossBlocks = blocks.filter((b) => b.type === "game.boss");

  if (isLoading) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-3">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="font-body text-[15px] font-semibold text-muted">
              Loading your challenges…
            </p>
          </div>
        </main>
      </StudentShell>
    );
  }

  return (
    <StudentShell displayName={homeData?.student.displayName} sparksTotal={sparksTotal}>
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-6 py-5 md:py-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display font-bold text-[28px] md:text-[34px] text-ink leading-[1.1]">
            Play
          </h1>
          <SparksStar value={sparksTotal} />
        </div>

        {error ? (
          <Card tone="feedback" padding="md" role="status">
            <p className="font-body text-[15px] font-semibold text-ink">{error}</p>
          </Card>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-[380px_1fr] gap-6 items-start">
          <div className="space-y-4">
            {questBlocks.length > 0 ? (
              questBlocks.map((block, idx) => (
                <Screen
                  key={`quest-${idx}`}
                  screen={playBlockScreen(block)}
                  callbacks={{ onStartQuest: handleStartQuest, onStartBoss: handleStartBoss }}
                />
              ))
            ) : (
              <Card tone="honey" padding="md" className="space-y-3">
                <h2 className="font-display font-bold text-[20px] text-ink">Today&apos;s quest</h2>
                <p className="font-body text-[14px] text-quest-muted">
                  Add an active world to build your daily quest.
                </p>
                <Link
                  href="/worlds/new"
                  prefetch={false}
                  className="ui-btn-secondary inline-flex items-center justify-center min-h-[44px] px-4 rounded-[var(--radius-md)] font-body text-[14px] font-bold ui-focus-ring"
                >
                  Add a world
                </Link>
              </Card>
            )}

            <SparksMilestoneCard sparksTotal={sparksTotal} />
          </div>

          <section aria-labelledby="play-bosses-heading" className="space-y-4">
            <div className="space-y-1">
              <h2
                id="play-bosses-heading"
                className="font-display font-bold text-[22px] text-ink leading-[1.2]"
              >
                Boss battles
              </h2>
              <p className="font-body text-[15px] text-muted leading-[1.4]">
                8 questions, no hints, no rush. Get 6 right to win.
              </p>
            </div>

            {bossBlocks.length === 0 ? (
              <Card tone="surface" padding="md" className="space-y-2">
                <p className="font-body text-[15px] text-muted">
                  No boss battles are active in your worlds right now.
                </p>
              </Card>
            ) : (
              <div className="space-y-3">
                {bossBlocks.map((block) => (
                  <Screen
                    key={`boss-${block.data.boss.worldId}-${block.data.boss.unitId}`}
                    screen={playBlockScreen(block)}
                    callbacks={{ onStartQuest: handleStartQuest, onStartBoss: handleStartBoss }}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </StudentShell>
  );
}
