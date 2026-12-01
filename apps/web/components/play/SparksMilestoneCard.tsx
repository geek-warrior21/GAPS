"use client";

import React from "react";
import { Card } from "@/components/ui/Card";
import { getSparksMilestoneProgress } from "./play-helpers";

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
