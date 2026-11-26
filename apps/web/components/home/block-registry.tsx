"use client";

import React from "react";
import Link from "next/link";
import type { GapMapConceptNode } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import { Sprinkles } from "@/components/ui/Sprinkles";
import { STATUS_CONFIG, StatusChip, StatusIcon, type StatusType } from "@/components/ui/StatusIcon";
import {
  type ComebackBlockData,
  type ContinueBlockData,
  type GapMapPreviewBlockData,
  type HomeBlock,
  type QuestBlockData,
  type WeekDayState,
  mapQuestSlotAppearance,
} from "./home-helpers";

export interface HomeBlockHandlers {
  onNavigate: (href: string) => void;
  onStartQuest: () => void;
  onDismissComeback: (cardId: string) => void;
  onSelectConcept: (concept: GapMapConceptNode) => void;
}

/** Week rhythm header strip shared by mobile row and desktop H1 alignment. */
export function WeekRhythmRow({ days }: { days: WeekDayState[] }) {
  const summaryLabel = days
    .map(
      (d) => `${d.name}${d.isToday ? " (today)" : ""}: ${d.isActive ? "active" : "not active yet"}`,
    )
    .join(", ");

  return (
    <div className="flex items-center justify-between gap-3 md:justify-end">
      <span className="font-body text-[14px] text-muted shrink-0">This week</span>
      <ul aria-label={`This week: ${summaryLabel}`} className="flex items-center gap-1.5">
        {days.map((day, idx) => {
          const styleClass = day.isActive
            ? day.isToday
              ? "bg-primary text-white outline-2 outline-dashed outline-primary outline-offset-2"
              : "bg-primary text-white"
            : day.isToday
              ? "bg-empty border-2 border-dashed border-primary text-ink"
              : "bg-empty text-muted";

          return (
            <li
              key={`${day.name}-${idx}`}
              title={day.isToday ? `${day.name} (Today)` : day.name}
              className={`h-[26px] w-[26px] rounded-full font-body font-bold text-[12px] leading-none flex items-center justify-center select-none ${styleClass}`}
            >
              {day.letter}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Decorative fraction bar model displayed on the Home hero card (non-interactive). */
function DecorativeFractionBars() {
  return (
    <div className="flex flex-col gap-2 w-full md:max-w-[520px]" aria-hidden="true">
      {/* Quarters bar: 1 part --honey, 3 empty white */}
      <div className="grid grid-cols-4 gap-[3px] h-[22px] md:h-[26px]">
        <div className="bg-honey rounded-l-[var(--radius-xs)] rounded-r-[2px]" />
        <div className="bg-surface rounded-[2px]" />
        <div className="bg-surface rounded-[2px]" />
        <div className="bg-surface rounded-r-[var(--radius-xs)] rounded-l-[2px]" />
      </div>
      {/* Thirds bar: 2 parts --primary-mid, 1 empty white */}
      <div className="grid grid-cols-3 gap-[3px] h-[22px] md:h-[26px]">
        <div className="bg-primary-mid rounded-l-[var(--radius-xs)] rounded-r-[2px]" />
        <div className="bg-primary-mid rounded-[2px]" />
        <div className="bg-surface rounded-r-[var(--radius-xs)] rounded-l-[2px]" />
      </div>
    </div>
  );
}

/** Registered element `card.continue` — sole primary CTA on Home. */
export function ContinueBlock({
  data,
  handlers,
}: {
  data: ContinueBlockData;
  handlers: HomeBlockHandlers;
}) {
  if (data.variant === "first_visit") {
    return (
      <Card
        tone="hero"
        padding="none"
        className="w-full p-[18px] md:px-[30px] md:py-[28px] md:flex-[999_1_560px] order-1"
      >
        <Sprinkles />
        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-body text-[15px] text-muted-on-sky">Welcome</span>
            <StatusChip status="not_assessed" size={18} />
          </div>

          <h2 className="font-display font-bold text-[28px] leading-[1.08] max-w-[230px] md:max-w-[540px] md:font-extrabold md:text-[44px] md:leading-[1.05] text-ink">
            {data.title}
          </h2>

          <DecorativeFractionBars />

          <p className="font-body text-[15px] text-muted-on-sky">{data.subtitleCopy}</p>

          <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-3">
            <Button
              variant="primary"
              size="lg"
              className="w-full md:w-auto md:px-9"
              onClick={() => handlers.onNavigate(data.primaryHref)}
            >
              {data.primaryLabel}
            </Button>

            {data.secondaryHref && data.secondaryLabel && (
              <Button
                variant="text"
                className="justify-center md:px-4"
                onClick={() => handlers.onNavigate(data.secondaryHref!)}
              >
                {data.secondaryLabel}
              </Button>
            )}
          </div>
        </div>
      </Card>
    );
  }

  if (data.variant === "strand_complete") {
    return (
      <Card
        tone="hero"
        padding="none"
        className="w-full p-[18px] md:px-[30px] md:py-[28px] md:flex-[999_1_560px] order-1"
      >
        <Sprinkles />
        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display font-bold text-[28px] leading-[1.08] max-w-[230px] md:max-w-[480px] md:font-extrabold md:text-[44px] md:leading-[1.05] text-ink">
              {data.title}
            </h2>
            <div className="shrink-0">
              <Mascot mood="cheer" size={64} />
            </div>
          </div>

          <DecorativeFractionBars />

          <p className="font-body text-[15px] text-muted-on-sky">{data.subtitleCopy}</p>

          <div className="pt-1">
            <Button
              variant="primary"
              size="lg"
              className="w-full md:w-auto md:px-9"
              onClick={() => handlers.onNavigate(data.primaryHref)}
            >
              {data.primaryLabel}
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card
      tone="hero"
      padding="none"
      className="w-full p-[18px] md:px-[30px] md:py-[28px] md:flex-[999_1_560px] order-1"
    >
      <Sprinkles />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-body text-[15px] text-muted-on-sky">
            Pick up where you left off
          </span>
          <StatusChip status={data.focusStatus} size={18} data-status={data.focusStatus} />
        </div>

        <h2 className="font-display font-bold text-[28px] leading-[1.08] max-w-[230px] md:max-w-none md:font-extrabold md:text-[44px] md:leading-[1.05] text-ink">
          {data.title}
        </h2>

        <DecorativeFractionBars />

        <p className="font-body text-[15px] text-muted-on-sky">{data.subtitleCopy}</p>

        <div className="pt-1">
          <Button
            variant="primary"
            size="lg"
            className="w-full md:w-auto md:px-9"
            onClick={() => handlers.onNavigate(data.primaryHref)}
          >
            {data.primaryLabel}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** Registered element `card.comeback` — green milestone card shown when unseen. */
export function ComebackBlock({
  data,
  handlers,
}: {
  data: ComebackBlockData;
  handlers: HomeBlockHandlers;
}) {
  return (
    <Card
      tone="green"
      padding="none"
      className="w-full p-4 md:p-5 order-2 md:order-3"
      data-testid="comeback-card"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0 text-green" aria-hidden="true">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 17l6-6 4 4 8-8" />
              <path d="M17 7h4v4" />
            </svg>
          </div>
          <div>
            <h3 className="font-display font-bold text-[22px] leading-[1.2] text-green-ink">
              That&apos;s a comeback!
            </h3>
            <p className="mt-1 font-body text-[15px] leading-[1.45] text-text">
              {data.card.message.story || data.card.message.headline}
            </p>
          </div>
        </div>

        <Button
          variant="text"
          className="self-start sm:self-center shrink-0"
          onClick={() => handlers.onDismissComeback(data.card.id)}
        >
          Nice!
        </Button>
      </div>
    </Card>
  );
}

/** Registered element `card.quest` — white surface on mobile, honey lip card on desktop. */
export function QuestHomeBlock({
  data,
  handlers,
}: {
  data: QuestBlockData;
  handlers: HomeBlockHandlers;
}) {
  const { quest } = data;
  const completedCount = quest.slots.filter((s) => s.completed).length;
  const isCompleted = quest.status === "completed" || completedCount === quest.slots.length;
  const buttonLabel = isCompleted
    ? "Done for today"
    : completedCount > 0
      ? "Keep going"
      : "Start quest";

  return (
    <section
      aria-labelledby="home-quest-heading"
      className="w-full md:flex-[1_1_340px] order-3 md:order-2 rounded-[var(--radius-lg)] bg-surface border border-line p-4 md:p-5 md:bg-honey-soft md:border-honey-lip/80 md:shadow-[0_6px_0_var(--honey-lip)] flex flex-col justify-between gap-4"
    >
      <div className="space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 text-honey-deep shrink-0" aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 21V4" />
                <path d="M5 4h11l-2 4 2 4H5" />
              </svg>
            </span>
            <div>
              <h2
                id="home-quest-heading"
                className="font-display font-bold text-[20px] leading-[1.2] text-ink"
              >
                Today&apos;s quest
              </h2>
              <p className="mt-1 font-body tabular-nums text-[14px] text-muted">
                {quest.slots.length} questions, about 5 minutes. No rush.
              </p>
            </div>
          </div>

          <span className="shrink-0 rounded-[var(--radius-xs)] bg-honey-soft md:bg-surface px-2.5 py-1 font-body tabular-nums text-[13px] font-bold text-honey-ink">
            +20
          </span>
        </div>

        {/* Slot pills */}
        <div className="flex flex-wrap gap-2 md:grid md:grid-cols-2">
          {quest.slots.map((slot) => {
            const appearance = mapQuestSlotAppearance(slot.kind);
            return (
              <span
                key={slot.slotId}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 font-body text-[13px] font-semibold leading-none ${appearance.chipClass}`}
              >
                {slot.completed && (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
                <span>{appearance.label}</span>
              </span>
            );
          })}
        </div>
      </div>

      <Button
        variant="secondary"
        size="md"
        className="w-full"
        disabled={isCompleted}
        onClick={handlers.onStartQuest}
      >
        {buttonLabel}
      </Button>
    </section>
  );
}

const LEGEND_ORDER: StatusType[] = [
  "retained",
  "demonstrated",
  "developing",
  "needs_support",
  "not_assessed",
];

/** Registered element `card.gapmap_preview` — compact rows on mobile, 3-column map on desktop. */
export function GapMapPreviewBlock({
  data,
  handlers,
}: {
  data: GapMapPreviewBlockData;
  handlers: HomeBlockHandlers;
}) {
  const { chapters, counts } = data;
  const captionText = `${counts.canDo} you can do, ${counts.gettingThere} getting there, ${counts.toWorkOn} to work on, ${counts.toExplore} to explore.`;

  return (
    <Card tone="surface" padding="none" className="w-full p-4 md:p-6 order-4">
      <div className="flex items-center justify-between gap-2 mb-3 md:mb-5">
        <h2 className="font-display font-bold text-[20px] md:text-[24px] leading-[1.2] text-ink">
          Your GapMap preview
        </h2>

        <Link
          href="/gapmap"
          className="md:hidden font-body text-[14px] font-semibold text-primary hover:text-primary-deep min-h-[44px] inline-flex items-center ui-focus-ring rounded-[var(--radius-xs)] px-1"
        >
          Open map
        </Link>

        <Link
          href="/gapmap"
          className="hidden md:inline-flex font-body text-[15px] font-semibold text-primary hover:text-primary-deep min-h-[44px] items-center ui-focus-ring rounded-[var(--radius-xs)] px-1"
        >
          Open the full map
        </Link>
      </div>

      {/* Mobile compact preview rows */}
      <div className="md:hidden">
        <div role="img" aria-label={`GapMap summary: ${captionText}`} className="space-y-3">
          {chapters.map((chapter) => (
            <div key={chapter.id} className="flex items-center gap-3">
              <span className="w-[86px] shrink-0 font-body text-[13px] text-muted truncate">
                {chapter.shortName}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {chapter.concepts.map((concept) => (
                  <StatusIcon key={concept.id} status={concept.status} size={20} aria-hidden />
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="mt-3 font-body tabular-nums text-[13px] text-muted">{captionText}</p>
      </div>

      {/* Desktop 3-column chapter panel + 5-status legend */}
      <div className="hidden md:block">
        <div className="grid grid-cols-3 gap-4">
          {chapters.map((chapter) => (
            <div
              key={chapter.id}
              className="rounded-[24px] bg-surface-2 border border-line p-4 flex flex-col gap-1"
            >
              <h3 className="font-body text-[14px] font-bold text-muted px-2 pb-1">
                {chapter.title}
              </h3>

              {chapter.concepts.map((concept) => (
                <button
                  key={concept.id}
                  type="button"
                  onClick={() => handlers.onSelectConcept(concept)}
                  className="min-h-[44px] w-full px-2 rounded-[var(--radius-md)] flex items-center gap-2.5 text-left font-body text-[16px] text-ink hover:bg-surface transition-colors ui-focus-ring"
                >
                  <StatusIcon status={concept.status} size={18} aria-hidden />
                  <span className="truncate">{concept.studentTitle}</span>
                </button>
              ))}
            </div>
          ))}
        </div>

        <div className="mt-5 pt-4 border-t border-line flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            {LEGEND_ORDER.map((status) => (
              <div key={status} className="inline-flex items-center gap-1.5">
                <StatusIcon status={status} size={16} aria-hidden />
                <span className="font-body text-[13px] text-text">
                  {STATUS_CONFIG[status].label}
                </span>
              </div>
            ))}
          </div>

          <p className="font-body tabular-nums text-[13px] text-muted">{captionText}</p>
        </div>
      </div>
    </Card>
  );
}

export type RegisteredHomeBlockComponent<K extends HomeBlock["type"]> = React.FC<{
  data: Extract<HomeBlock, { type: K }>["data"];
  handlers: HomeBlockHandlers;
}>;

export const HOME_BLOCK_REGISTRY: {
  [K in HomeBlock["type"]]: RegisteredHomeBlockComponent<K>;
} = {
  "card.continue": ContinueBlock,
  "card.comeback": ComebackBlock,
  "card.quest": QuestHomeBlock,
  "card.gapmap_preview": GapMapPreviewBlock,
};

/** Renders any Home UI block through the Prompt-1B-aligned element registry. */
export function RegisteredHomeBlock({
  block,
  handlers,
}: {
  block: HomeBlock;
  handlers: HomeBlockHandlers;
}) {
  switch (block.type) {
    case "card.continue": {
      const Component = HOME_BLOCK_REGISTRY["card.continue"];
      return <Component data={block.data} handlers={handlers} />;
    }
    case "card.comeback": {
      const Component = HOME_BLOCK_REGISTRY["card.comeback"];
      return <Component data={block.data} handlers={handlers} />;
    }
    case "card.quest": {
      const Component = HOME_BLOCK_REGISTRY["card.quest"];
      return <Component data={block.data} handlers={handlers} />;
    }
    case "card.gapmap_preview": {
      const Component = HOME_BLOCK_REGISTRY["card.gapmap_preview"];
      return <Component data={block.data} handlers={handlers} />;
    }
  }
}
