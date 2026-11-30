"use client";

import React from "react";
import { resolveCategoryTone } from "./world-tokens";

export interface ProgressRingProps {
  done: number;
  total: number;
  colour?: string;
  preparing?: boolean;
  size?: number;
  showLabel?: boolean;
  className?: string;
}

/** Circular world progress indicator paired with a numeric ratio label. */
export function ProgressRing({
  done,
  total,
  colour = "primary",
  preparing = false,
  size = 44,
  showLabel = true,
  className = "",
}: ProgressRingProps) {
  const safeTotal = Math.max(0, total);
  const clampedDone = Math.max(0, Math.min(done, safeTotal));
  const ratio = safeTotal > 0 ? clampedDone / safeTotal : 0;
  const strokeWidth = 4;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);
  const tone = resolveCategoryTone(colour);
  const complete = safeTotal > 0 && clampedDone >= safeTotal;
  const strokeColor = complete ? "var(--green)" : tone.strokeCssVar;

  const ariaText = preparing
    ? "Getting your world ready"
    : `${clampedDone} of ${safeTotal} skills completed`;

  return (
    <div className={`inline-flex items-center gap-2 ${className}`} role="img" aria-label={ariaText}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="shrink-0 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--empty)"
          strokeWidth={strokeWidth}
        />
        {!preparing && safeTotal > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        )}
      </svg>
      {showLabel && (
        <span className="font-body text-[14px] font-bold text-ink tabular-nums leading-none">
          {preparing ? "…" : `${clampedDone}/${safeTotal}`}
        </span>
      )}
    </div>
  );
}
