"use client";

import React from "react";
import Link from "next/link";
import type { WorldSummaryDto } from "@gaps/contracts";
import worldsMessages from "@/messages/groups/worlds.json";
import { ProgressRing } from "./ProgressRing";
import { WorldIcon } from "./WorldIcon";
import { resolveCategoryTone } from "./world-tokens";

// Only the message groups this file renders (student routes ship only these).
const messages = { worlds: worldsMessages };

function formatLastStudiedIst(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}

export interface WorldCardProps {
  world: WorldSummaryDto;
  actionLabel?: string;
  onAction?: (world: WorldSummaryDto) => void;
  className?: string;
}

/**
 * Reusable card summarizing a single World on Home and /worlds.
 * Displays category colour tint + icon + label, preparing dots, pause/archived pills,
 * progress ring, and next skill without any subject-specific formatting.
 */
export function WorldCard({ world, actionLabel, onAction, className = "" }: WorldCardProps) {
  const tone = resolveCategoryTone(world.colour);
  const isPreparing = world.courseStatus === "preparing";
  const isPaused = world.status === "paused";
  const isArchived = world.status === "archived";

  return (
    <div
      data-testid={`world-card-${world.id}`}
      className={`bg-surface border border-line border-t-4 ${tone.accentBorderTop} rounded-[var(--radius-lg)] p-4 flex flex-col justify-between gap-3 transition-shadow hover:shadow-sm ${className}`}
    >
      <Link
        href={`/worlds/${encodeURIComponent(world.id)}`}
        prefetch={false}
        className="block rounded-[var(--radius-sm)] space-y-3 min-h-[44px] ui-focus-ring"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-10 h-10 rounded-[var(--radius-md)] border ${tone.iconBg} ${tone.border} ${tone.text} inline-flex items-center justify-center shrink-0`}
            >
              <WorldIcon icon={world.icon} size={20} />
            </span>
            <div className="min-w-0">
              <span className={`block font-body text-[12px] font-bold ${tone.text} truncate`}>
                {world.category.title}
              </span>
              <h3 className="font-display font-bold text-[19px] leading-snug text-ink line-clamp-2">
                {world.title}
              </h3>
            </div>
          </div>

          <ProgressRing
            done={world.progress.done}
            total={world.progress.total}
            colour={world.colour}
            preparing={isPreparing}
            size={42}
            showLabel={!isPreparing}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {world.assigned && (
            <span
              data-testid="world-from-teacher"
              className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-primary-soft border border-line px-2 py-0.5 font-body text-[12px] font-bold text-primary-deep"
            >
              {messages.worlds.fromTeacher}
            </span>
          )}
          {world.pinned && !isArchived && (
            <span className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-honey-soft border border-honey-lip px-2 py-0.5 font-body text-[12px] font-bold text-honey-ink">
              Pinned
            </span>
          )}
          {isPaused && (
            <span className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-orange-soft border border-feedback-line px-2 py-0.5 font-body text-[12px] font-bold text-orange-ink">
              Taking a break
            </span>
          )}
          {isArchived && (
            <span className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-surface-2 border border-line px-2 py-0.5 font-body text-[12px] font-bold text-muted">
              Put away
            </span>
          )}
          {!isPreparing && world.reviewsDue > 0 && world.status === "active" && (
            <span className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-honey-soft border border-honey-lip px-2 py-0.5 font-body text-[12px] font-bold text-honey-ink tabular-nums">
              {world.reviewsDue} quick check due
            </span>
          )}
        </div>

        {isPreparing ? (
          <div className="rounded-[var(--radius-sm)] bg-surface-2 border border-line p-3 space-y-1">
            <div className="flex items-center gap-2 font-body text-[14px] font-semibold text-ink">
              <span>Getting your world ready…</span>
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <span className="w-1.5 h-1.5 rounded-full bg-primary preparing-dot-1" />
                <span className="w-1.5 h-1.5 rounded-full bg-primary preparing-dot-2" />
                <span className="w-1.5 h-1.5 rounded-full bg-primary preparing-dot-3" />
              </span>
            </div>
            <p className="font-body text-[13px] text-muted">
              We&apos;ll put it here when it&apos;s ready.
            </p>
          </div>
        ) : isArchived ? (
          <p className="font-body text-[14px] text-muted">
            You can bring it back anytime. Your progress stays.
          </p>
        ) : (
          <div className="space-y-1">
            <p className="font-body text-[14px] text-muted truncate">
              {world.next ? `Next: ${world.next.studentTitle}` : "All skills lit up in this world!"}
            </p>
            {typeof world.progress.inProgress === "number" &&
              typeof world.progress.notStarted === "number" && (
                <p
                  data-testid="world-progress-breakdown"
                  className="font-body text-[12px] text-muted tabular-nums"
                >
                  {messages.worlds.progressBreakdown
                    .replace("{done}", String(world.progress.done))
                    .replace("{inProgress}", String(world.progress.inProgress))
                    .replace("{notStarted}", String(world.progress.notStarted))}
                </p>
              )}
            <p data-testid="world-last-studied" className="font-body text-[12px] text-muted">
              {world.lastStudiedAt
                ? messages.worlds.lastStudiedOn.replace(
                    "{date}",
                    formatLastStudiedIst(world.lastStudiedAt),
                  )
                : messages.worlds.notStudiedYet}
            </p>
          </div>
        )}
      </Link>

      {actionLabel && onAction && (
        <div className="pt-1 border-t border-line/70 flex justify-end">
          <button
            type="button"
            onClick={() => onAction(world)}
            className="min-h-[44px] px-3.5 rounded-[var(--radius-sm)] border border-line bg-surface-2 hover:bg-primary-soft font-body text-[14px] font-bold text-primary-deep transition-colors cursor-pointer ui-focus-ring"
          >
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}
