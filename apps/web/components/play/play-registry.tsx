"use client";

import React from "react";
import type { QuestDto, UnitBossInfoDto } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import { Sprinkles } from "@/components/ui/Sprinkles";
import { QuestSlotRow } from "@/components/worlds/QuestSlotRow";
import { WorldChip } from "@/components/worlds/WorldChip";
import { BossCharacter } from "./BossCharacter";
import {
  formatBossUnlockCopy,
  getSparksMilestoneProgress,
  type BossWorldMeta,
  type PlayBlock,
} from "./play-helpers";

function LockIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-muted shrink-0"
      role="img"
      aria-label="Locked"
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function CrownIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <path
        d="M3.5 18.5L5.5 7.5L10 12L12 5.5L14 12L18.5 7.5L20.5 18.5H3.5Z"
        fill="var(--honey)"
        stroke="var(--honey-ink)"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PlayQuestCardElement({
  quest,
  onStartQuest,
}: {
  quest: QuestDto;
  onStartQuest: () => void;
}) {
  const completedCount = quest.slots.filter((s) => s.completed).length;
  const isCompleted = quest.status === "completed" || completedCount === quest.slots.length;
  const buttonLabel = completedCount > 0 ? "Keep going" : "Start quest";

  return (
    <Card
      tone="honey"
      padding="none"
      data-testid="play-quest-card"
      className="p-5 relative overflow-hidden"
    >
      <Sprinkles tone="honey" />

      <div className="relative z-10 space-y-4">
        <div className="space-y-1 pr-10">
          <h2 className="font-display font-bold text-[22px] text-ink leading-[1.2]">
            Today&apos;s quest
          </h2>
          <p className="font-body text-[15px] text-quest-muted leading-[1.4]">
            {quest.slots.length} questions, about 5 minutes. Hints are fine.
          </p>
        </div>

        <div className="space-y-2">
          {quest.slots.map((slot) => (
            <QuestSlotRow key={slot.slotId} slot={slot} />
          ))}
        </div>

        {isCompleted ? (
          <div className="flex items-center gap-3 pt-1">
            <Mascot mood="cheer" size={44} />
            <p className="font-body text-[15px] font-bold text-ink leading-[1.35]">
              Quest done! Come back tomorrow for a new one.
            </p>
          </div>
        ) : (
          <div className="flex items-center gap-3 pt-1">
            <Button
              variant="primary"
              size="md"
              onClick={onStartQuest}
              data-testid="play-start-quest-btn"
              className="!min-h-[50px] h-[50px] px-6"
            >
              {buttonLabel}
            </Button>
            <span className="font-body text-[15px] font-bold text-honey-ink tabular-nums">
              +20 Sparks
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}

export function PlayBossCardElement({
  boss,
  playedToday,
  artKey = boss.unitId,
  worldMeta,
  onStartBoss,
}: {
  boss: UnitBossInfoDto;
  playedToday: boolean;
  artKey?: string;
  worldMeta?: BossWorldMeta;
  onStartBoss: (unitId: string, worldId: string) => void;
}) {
  const isLocked = !boss.unlocked;
  const isDefeated = boss.status === "defeated" && boss.unlocked;
  const isReady = !isLocked && !isDefeated;
  const unlockCopy = formatBossUnlockCopy(boss);
  const lastScore = boss.lastResult?.correctN ?? 6;
  const totalN = boss.lastResult?.totalN ?? 8;

  const containerStyle = isReady
    ? "bg-surface border-2 border-pin-filled-border shadow-[0_4px_0_var(--primary-tint)]"
    : isLocked
      ? "bg-surface-2 border-2 border-dashed border-line"
      : "bg-surface border border-line";

  const canPlayDefeatedAgain = isDefeated && !playedToday;

  const innerContent = (
    <>
      <BossCharacter character={artKey} size={62} locked={isLocked} defeated={isDefeated} />

      <div className="min-w-0 flex-1 space-y-1 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display font-bold text-[18px] text-ink leading-[1.2]">{boss.name}</h3>
          {worldMeta && (
            <WorldChip
              title={worldMeta.title}
              icon={worldMeta.icon}
              colour={worldMeta.colour}
              size="sm"
            />
          )}
        </div>
        <p className="font-body text-[14px] text-muted leading-[1.35]">{boss.unitTitle}</p>
        {isLocked ? (
          <p className="font-body text-[13px] text-muted leading-[1.4] pt-0.5">{unlockCopy}</p>
        ) : null}
      </div>

      <div className="shrink-0 flex flex-col items-end gap-1.5">
        {isLocked ? <LockIcon /> : null}

        {isReady ? (
          <Button
            variant="primary"
            size="md"
            onClick={() => onStartBoss(boss.unitId, boss.worldId)}
            data-testid={`boss-battle-btn-${boss.unitId}`}
            className="!min-h-[44px] h-[44px] !rounded-full px-5 text-[15px]"
          >
            Battle
          </Button>
        ) : null}

        {isDefeated ? (
          <div className="flex flex-col items-end gap-1">
            <span
              data-testid={`boss-defeated-pill-${boss.unitId}`}
              className="inline-flex items-center rounded-full bg-green-soft border border-green-line px-3 py-1 font-body text-[13px] font-bold text-green-ink tabular-nums"
            >
              Beaten {lastScore} of {totalN}
            </span>
            {playedToday ? (
              <span className="font-body text-[12px] font-semibold text-muted">Back tomorrow</span>
            ) : (
              <span className="font-body text-[12px] font-semibold text-primary-deep">
                Play again
              </span>
            )}
          </div>
        ) : null}
      </div>
    </>
  );

  if (canPlayDefeatedAgain) {
    return (
      <button
        type="button"
        onClick={() => onStartBoss(boss.unitId, boss.worldId)}
        data-testid={`boss-card-${boss.unitId}`}
        className={`w-full rounded-[24px] px-[14px] py-3 flex items-center gap-3 transition-colors hover:bg-surface-2 cursor-pointer ui-focus-ring ${containerStyle}`}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <div
      data-testid={`boss-card-${boss.unitId}`}
      className={`w-full rounded-[24px] px-[14px] py-3 flex items-center gap-3 ${containerStyle}`}
    >
      {innerContent}
    </div>
  );
}

export function SparksMilestoneCard({ sparksTotal }: { sparksTotal: number }) {
  const progress = getSparksMilestoneProgress(sparksTotal);

  return (
    <Card tone="surface" padding="md" data-testid="sparks-milestone-card" className="space-y-3">
      <div className="flex items-center gap-3">
        <div
          className="h-10 w-10 rounded-full bg-tangerine-soft flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <CrownIcon />
        </div>
        <p className="font-body text-[15px] font-semibold text-ink leading-[1.35]">
          {progress.allUnlocked
            ? `All ${progress.targetMilestone} Sparks milestones unlocked!`
            : `${progress.remaining} more Sparks to unlock the ${progress.accessoryName}`}
        </p>
      </div>

      <div
        role="img"
        aria-label={`${progress.sparksTotal} of ${progress.targetMilestone} Sparks`}
        className="w-full h-[10px] rounded-full bg-empty overflow-hidden"
      >
        <div
          className="h-full rounded-full bg-honey transition-[width] duration-300"
          style={{ width: `${progress.percent}%` }}
        />
      </div>
    </Card>
  );
}

export const PLAY_ELEMENT_REGISTRY = {
  "card.quest": PlayQuestCardElement,
  "card.boss": PlayBossCardElement,
} as const;

export function PlayElementRenderer({
  block,
  onStartQuest,
  onStartBoss,
}: {
  block: PlayBlock;
  onStartQuest: () => void;
  onStartBoss: (unitId: string, worldId: string) => void;
}) {
  switch (block.type) {
    case "card.quest":
      return <PlayQuestCardElement quest={block.data.quest} onStartQuest={onStartQuest} />;
    case "card.boss":
      return (
        <PlayBossCardElement
          boss={block.data.boss}
          playedToday={block.data.playedToday}
          artKey={block.data.artKey}
          worldMeta={block.data.worldMeta}
          onStartBoss={onStartBoss}
        />
      );
  }
}
