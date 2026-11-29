"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { BossBattleInfoDto, HomeDashboardResponse, QuestDto } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { Card } from "@/components/ui/Card";
import { SparksStar } from "@/components/ui/SparksStar";
import { PlayElementRenderer, SparksMilestoneCard } from "@/components/play/play-registry";
import { buildPlayBlocks } from "@/components/play/play-helpers";

export default function PlayPage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<HomeDashboardResponse | null>(null);
  const [quest, setQuest] = useState<QuestDto | null>(null);
  const [bosses, setBosses] = useState<BossBattleInfoDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadPlayData() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;
      try {
        const [homeRes, questRes, bossesRes] = await Promise.all([
          fetch("/api/v1/home"),
          fetch("/api/v1/quests/today"),
          fetch("/api/v1/bosses"),
        ]);
        if (!active) return;

        if (homeRes.status === 401 || questRes.status === 401 || bossesRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }

        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as HomeDashboardResponse;
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          if (active) setHomeData(homeJson);
        }

        if (questRes.ok) {
          const questJson = (await questRes.json()) as { quest?: QuestDto };
          if (active && questJson.quest) setQuest(questJson.quest);
        }

        if (bossesRes.ok) {
          const bossesJson = (await bossesRes.json()) as { bosses?: BossBattleInfoDto[] };
          if (active) setBosses(bossesJson.bosses ?? []);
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

  const handleStartBoss = (chapterId: string) => {
    const chapterConceptMap: Record<string, string> = {
      A: "MATH-FRAC-PART",
      B: "MATH-NUM-LCM",
      C: "MATH-FRAC-DEC",
    };
    const conceptId = chapterConceptMap[chapterId] ?? "MATH-FRAC-PART";
    router.push(`/session?conceptId=${conceptId}&mode=boss`);
  };

  const effectiveQuest = quest ?? homeData?.dailyQuest ?? null;
  const sparksTotal = homeData?.student.sparksTotal ?? 0;
  const blocks = buildPlayBlocks(effectiveQuest, bosses);
  const questBlocks = blocks.filter((b) => b.type === "card.quest");
  const bossBlocks = blocks.filter((b) => b.type === "card.boss");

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
        {/* Top row: "Play" title + SparksStar on right */}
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
          {/* Left column (380px desktop): Today's quest + Sparks progress */}
          <div className="space-y-4">
            {questBlocks.map((block, idx) => (
              <PlayElementRenderer
                key={`quest-${idx}`}
                block={block}
                onStartQuest={handleStartQuest}
                onStartBoss={handleStartBoss}
              />
            ))}

            <SparksMilestoneCard sparksTotal={sparksTotal} />
          </div>

          {/* Right column: Boss battles */}
          <section aria-labelledby="play-bosses-heading" className="space-y-4">
            <div className="space-y-1">
              <h2
                id="play-bosses-heading"
                className="font-display font-bold text-[22px] text-ink leading-[1.2]"
              >
                Boss battles
              </h2>
              <p className="font-body text-[15px] text-muted leading-[1.4]">
                One for each chapter. 8 questions, no hints, no rush. Get 6 right to win.
              </p>
            </div>

            <div className="space-y-3">
              {bossBlocks.map((block) => (
                <PlayElementRenderer
                  key={`boss-${block.data.boss.chapterId}`}
                  block={block}
                  onStartQuest={handleStartQuest}
                  onStartBoss={handleStartBoss}
                />
              ))}
            </div>
          </section>
        </div>
      </main>
    </StudentShell>
  );
}
