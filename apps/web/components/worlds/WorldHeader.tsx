"use client";

import React, { useState } from "react";
import type { WorldDetailResponse } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import worldsMessages from "@/messages/groups/worlds.json";
import { ProgressRing } from "./ProgressRing";
import { WorldIcon } from "./WorldIcon";
import { resolveCategoryTone, resolveWorldFocusSubtitle } from "./world-tokens";

// Only the message groups this file renders (student routes ship only these).
const messages = { worlds: worldsMessages };

export interface WorldHeaderProps {
  detail: WorldDetailResponse;
  busyAction?: boolean;
  onContinue: () => void;
  onQuickCheck: () => void;
  onTogglePin: () => void;
  onTogglePause: () => void;
  onToggleArchive: () => void;
}

/** Top summary hero for /worlds/[worldId] with progress, actions, and world controls. */
export function WorldHeader({
  detail,
  busyAction = false,
  onContinue,
  onQuickCheck,
  onTogglePin,
  onTogglePause,
  onToggleArchive,
}: WorldHeaderProps) {
  const [confirmArchive, setConfirmArchive] = useState(false);
  const { world } = detail;
  const tone = resolveCategoryTone(world.colour);
  const isPreparing = world.courseStatus === "preparing";
  const isPaused = world.status === "paused";
  const isArchived = world.status === "archived";

  const subtitle = isPreparing
    ? "We'll put your map and steps right here when your world is ready."
    : detail.isCourseComplete
      ? "You have lit up every skill here! Pick any skill below to refresh."
      : resolveWorldFocusSubtitle({
          status: world.next?.status,
          reviewsDue: world.reviewsDue,
          quickCheckDoneAt: world.quickCheckDoneAt,
        });

  return (
    <Card tone="hero" padding="lg" className="w-full">
      <div className="relative z-10 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <span
              className={`w-12 h-12 rounded-[var(--radius-md)] border ${tone.iconBg} ${tone.border} ${tone.text} inline-flex items-center justify-center shrink-0`}
            >
              <WorldIcon icon={world.icon} size={26} />
            </span>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-[var(--radius-xs)] border ${tone.tintBg} ${tone.border} ${tone.text} px-2.5 py-0.5 font-body text-[12px] font-bold`}
                >
                  {world.category.title}
                </span>
                {world.assigned && (
                  <span
                    data-testid="world-from-teacher"
                    className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-primary-soft border border-line px-2 py-0.5 font-body text-[12px] font-bold text-primary-deep"
                  >
                    {messages.worlds.fromTeacher}
                  </span>
                )}
                {world.pinned && !isArchived && (
                  <span className="inline-flex items-center rounded-[var(--radius-xs)] bg-honey-soft border border-honey-lip px-2 py-0.5 font-body text-[12px] font-bold text-honey-ink">
                    Pinned
                  </span>
                )}
                {isPaused && (
                  <span className="inline-flex items-center rounded-[var(--radius-xs)] bg-orange-soft border border-feedback-line px-2 py-0.5 font-body text-[12px] font-bold text-orange-ink">
                    Taking a break
                  </span>
                )}
                {isArchived && (
                  <span className="inline-flex items-center rounded-[var(--radius-xs)] bg-surface border border-line px-2 py-0.5 font-body text-[12px] font-bold text-muted">
                    Put away
                  </span>
                )}
              </div>
              <h1 className="font-display font-bold text-[28px] md:text-[36px] leading-[1.1] text-ink">
                {world.title}
              </h1>
              <p className="font-body text-[15px] text-muted-on-sky max-w-2xl">
                {detail.description}
              </p>
            </div>
          </div>

          <div className="bg-surface/90 border border-sky-lip rounded-[var(--radius-md)] px-3.5 py-2.5 flex items-center gap-3 shrink-0">
            <ProgressRing
              done={world.progress.done}
              total={world.progress.total}
              colour={world.colour}
              preparing={isPreparing}
              size={48}
            />
            <span className="font-body text-[13px] text-muted">
              {isPreparing ? "Preparing" : "skills lit up"}
            </span>
          </div>
        </div>

        {isPreparing ? (
          <div
            data-testid="world-preparing-banner"
            className="rounded-[var(--radius-md)] bg-surface border border-sky-lip p-4 space-y-1"
          >
            <div className="flex items-center gap-2 font-display font-bold text-[18px] text-ink">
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
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {world.next && !isArchived && (
              <p className="font-body text-[15px] font-semibold text-ink">
                Next step: <span className="text-primary-deep">{world.next.studentTitle}</span>
              </p>
            )}
            <p className="font-body text-[14px] text-muted-on-sky">{subtitle}</p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {!isArchived ? (
                <Button
                  variant="primary"
                  size="lg"
                  disabled={busyAction}
                  onClick={onContinue}
                  data-testid="world-continue-btn"
                >
                  {world.reviewsDue > 0 ? "Quick check & continue" : "Continue"}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="lg"
                  disabled={busyAction}
                  onClick={onToggleArchive}
                  data-testid="world-restore-btn"
                >
                  Bring back this world
                </Button>
              )}

              {world.quickCheckDoneAt === null && !isArchived && (
                <Button
                  variant="secondary"
                  size="md"
                  disabled={busyAction}
                  onClick={onQuickCheck}
                  data-testid="world-quick-check-btn"
                >
                  Quick check (3 min)
                </Button>
              )}

              {!isArchived && (
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  <Button
                    variant="quiet"
                    size="md"
                    disabled={busyAction}
                    onClick={onTogglePin}
                    data-testid="world-pin-btn"
                  >
                    {world.pinned ? "Unpin" : "Pin"}
                  </Button>
                  <Button
                    variant="quiet"
                    size="md"
                    disabled={busyAction}
                    onClick={onTogglePause}
                    data-testid="world-pause-btn"
                  >
                    {isPaused ? "Resume world" : "Take a break from this world"}
                  </Button>
                  {world.assigned ? (
                    <p
                      className="font-body text-[13px] text-muted"
                      data-testid="world-assigned-stays"
                    >
                      {messages.worlds.assignedStays}
                    </p>
                  ) : (
                    <Button
                      variant="text"
                      size="md"
                      disabled={busyAction}
                      onClick={() => setConfirmArchive((prev) => !prev)}
                      data-testid="world-put-away-btn"
                    >
                      Put away
                    </Button>
                  )}
                </div>
              )}
            </div>

            {confirmArchive && !isArchived && (
              <div
                data-testid="world-put-away-confirm"
                className="rounded-[var(--radius-md)] bg-surface border border-line p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="font-body text-[15px] font-bold text-ink">Put away this world?</p>
                  <p className="font-body text-[14px] text-muted">
                    You can bring it back anytime. Your progress stays.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="md"
                    disabled={busyAction}
                    onClick={() => {
                      setConfirmArchive(false);
                      onToggleArchive();
                    }}
                    data-testid="world-confirm-put-away-btn"
                  >
                    Yes, put away
                  </Button>
                  <Button variant="quiet" size="md" onClick={() => setConfirmArchive(false)}>
                    Keep active
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
