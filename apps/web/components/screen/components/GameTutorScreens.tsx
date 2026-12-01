"use client";

import React from "react";
import type { QuestDto, QuestSlot, UnitBossInfoDto } from "@gaps/contracts";
import type { GameBossProps, GameQuestSlotProps, TutorChatProps } from "@gaps/registry";
import { BossCharacter } from "@/components/play/BossCharacter";
import { formatBossUnlockCopy, type BossWorldMeta } from "@/components/play/play-helpers";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import { Sprinkles } from "@/components/ui/Sprinkles";
import { QuestSlotRow } from "@/components/worlds/QuestSlotRow";
import { WorldChip } from "@/components/worlds/WorldChip";
import type { ScreenRenderContext } from "../types";

function LockBadgeIcon() {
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

export interface GameQuestSlotContent {
  /** A whole Daily Quest: drawn as the Play quest card. */
  readonly quest?: QuestDto;
  /** A single quest slot. */
  readonly slot?: QuestSlot;
}

function QuestCard({
  quest,
  onStartQuest,
}: {
  readonly quest: QuestDto;
  readonly onStartQuest?: () => void;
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

export function GameQuestSlotScreen({
  content,
  callbacks,
}: ScreenRenderContext<GameQuestSlotProps, GameQuestSlotContent>) {
  if (content?.quest) {
    return <QuestCard quest={content.quest} onStartQuest={callbacks?.onStartQuest} />;
  }

  const slot: QuestSlot = content?.slot ?? {
    slotId: "s1",
    title: "Practice skill",
    kind: "learn",
    conceptId: "SKILL-01",
    completed: false,
  };

  return (
    <div data-testid="screen-game-quest-slot" className="space-y-2">
      <QuestSlotRow slot={slot} />
      {!slot.completed && callbacks?.onStartQuest ? (
        <Button
          variant="primary"
          size="md"
          onClick={callbacks.onStartQuest}
          data-testid="play-start-quest-btn"
        >
          Start quest
        </Button>
      ) : null}
    </div>
  );
}

export interface GameBossContent {
  readonly boss?: UnitBossInfoDto;
  readonly artKey?: string;
  readonly worldMeta?: BossWorldMeta;
}

export function GameBossView({
  boss,
  playedToday,
  artKey = boss.unitId,
  worldMeta,
  onStartBoss,
}: {
  readonly boss: UnitBossInfoDto;
  readonly playedToday: boolean;
  readonly artKey?: string;
  readonly worldMeta?: BossWorldMeta;
  readonly onStartBoss?: (unitId: string, worldId: string) => void;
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
          {worldMeta ? (
            <WorldChip
              title={worldMeta.title}
              icon={worldMeta.icon}
              colour={worldMeta.colour}
              size="sm"
            />
          ) : null}
        </div>
        <p className="font-body text-[14px] text-muted leading-[1.35]">{boss.unitTitle}</p>
        {isLocked ? (
          <p className="font-body text-[13px] text-muted leading-[1.4] pt-0.5">{unlockCopy}</p>
        ) : null}
      </div>

      <div className="shrink-0 flex flex-col items-end gap-1.5">
        {isLocked ? <LockBadgeIcon /> : null}

        {isReady ? (
          <Button
            variant="primary"
            size="md"
            onClick={() => onStartBoss?.(boss.unitId, boss.worldId)}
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
        onClick={() => onStartBoss?.(boss.unitId, boss.worldId)}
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

export function GameBossScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<GameBossProps, GameBossContent>) {
  const boss: UnitBossInfoDto = content?.boss ?? {
    unitId: "unit_preview",
    unitTitle: "Unit Challenge",
    worldId: "wld_preview",
    name: "Unit Boss",
    title: "Unit Boss",
    unlocked: false,
    unlockRule: "Explore skills in this unit to unlock.",
    status: "locked",
    totalConcepts: 4,
    developingOrMasteredCount: 1,
    lastResult: null,
  };

  return (
    <GameBossView
      boss={boss}
      playedToday={Boolean(props.playedToday)}
      artKey={content?.artKey ?? boss.unitId}
      worldMeta={content?.worldMeta}
      onStartBoss={callbacks?.onStartBoss}
    />
  );
}

export interface TutorChatMessagePreview {
  readonly id: string;
  readonly role: "student" | "tutor";
  readonly text: string;
}

export interface TutorChatContent {
  readonly remainingTurns?: number;
  readonly messages?: readonly TutorChatMessagePreview[];
}

export function TutorChatScreen({
  props,
  content,
}: ScreenRenderContext<TutorChatProps, TutorChatContent>) {
  const messages = content?.messages ?? [];
  const remainingTurns = content?.remainingTurns ?? 10;

  return (
    <Card tone="surface" padding="md" data-testid="screen-tutor-chat" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display font-bold text-[18px] text-ink">Study helper</h3>
        <span className="font-body text-[12px] font-semibold text-muted tabular-nums">
          {remainingTurns} turns left
          {props.aiEnabled ? " (AI)" : " (Guided)"}
        </span>
      </div>

      <div className="space-y-2" role="log" aria-label="Helper conversation">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-[var(--radius-md)] px-3.5 py-2.5 font-body text-[14px] ${
              msg.role === "student"
                ? "bg-primary-soft border border-primary-tint text-ink ml-6"
                : "bg-surface-2 border border-line text-text mr-6"
            }`}
          >
            <p className="font-bold text-[12px] text-muted mb-0.5">
              {msg.role === "student" ? "You" : "Gaps helper"}
            </p>
            <p>{msg.text}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
