import React from "react";

export type MascotMood = "happy" | "thinking" | "cheer";

export interface MascotProps {
  mood?: MascotMood;
  size?: number;
  className?: string;
}

/**
 * Decorative Gaps Spark character (happy, thinking, or cheer moods).
 * Cheeks map to docs/DESIGN.md --tangerine. Always aria-hidden.
 */
export function Mascot({ mood = "happy", size = 64, className = "" }: MascotProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 select-none ${className}`}
    >
      {/* Spark body */}
      <path
        d="M40 4 C46 26 54 34 76 40 C54 46 46 54 40 76 C34 54 26 46 4 40 C26 34 34 26 40 4 Z"
        fill="var(--honey)"
        stroke="var(--ink)"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Tangerine cheeks */}
      <ellipse cx="28.5" cy="45" rx="4.2" ry="2.6" fill="var(--tangerine)" opacity="0.75" />
      <ellipse cx="51.5" cy="45" rx="4.2" ry="2.6" fill="var(--tangerine)" opacity="0.75" />

      {/* Eyes and mouth per mood */}
      {mood === "cheer" ? (
        <>
          <path
            d="M31 37 Q34.5 33 38 37"
            stroke="var(--ink)"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M42 37 Q45.5 33 49 37"
            stroke="var(--ink)"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M34 44 Q40 51 46 44"
            stroke="var(--ink)"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
        </>
      ) : (
        <>
          <ellipse cx="34.5" cy="37" rx="2.6" ry="3.4" fill="var(--ink)" />
          <ellipse cx="45.5" cy="37" rx="2.6" ry="3.4" fill="var(--ink)" />
          {mood === "thinking" ? (
            <path
              d="M36 46 H44"
              stroke="var(--ink)"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
          ) : (
            <path
              d="M35 44 Q40 48.5 45 44"
              stroke="var(--ink)"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </>
      )}
    </svg>
  );
}
