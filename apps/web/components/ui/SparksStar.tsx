import React from "react";

export function formatSparksValue(value: number): string {
  const safeValue = Math.max(0, Math.round(value));
  if (safeValue > 9999) {
    return `${(safeValue / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(safeValue);
}

export interface SparksStarProps {
  value: number;
  className?: string;
}

/**
 * Single 5-point Honey star rendering the learner's Sparks count inside it
 * in Noto Sans 700 with no enclosing pill or redundant "Sparks" text word.
 */
export function SparksStar({ value, className = "" }: SparksStarProps) {
  const displayValue = formatSparksValue(value);
  const fontSize = displayValue.length >= 5 ? 18 : displayValue.length === 4 ? 21 : 26;

  return (
    <svg
      viewBox="0 0 100 96"
      role="img"
      aria-label={`${value} Sparks`}
      className={`w-12 h-12 sm:w-[54px] sm:h-[54px] shrink-0 select-none ${className}`}
    >
      <polygon
        points="50,6 66.5,31 95.5,38.5 76.5,61 78,90 50,79 22,90 23.5,61 4.5,38.5 33.5,31"
        fill="var(--honey)"
        stroke="var(--honey-deep)"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <text
        x="50"
        y="64"
        textAnchor="middle"
        fill="var(--ink)"
        fontSize={fontSize}
        fontWeight="700"
        style={{ fontFamily: "var(--font-body)" }}
        className="font-body tabular-nums"
      >
        {displayValue}
      </text>
    </svg>
  );
}

export interface SparkIconProps {
  size?: number;
  className?: string;
}

/**
 * Small decorative 4-point spark icon for inline "+20 Sparks" text callouts.
 */
export function SparkIcon({ size = 16, className = "" }: SparkIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`inline-block shrink-0 ${className}`}
    >
      <path
        d="M8 1C8.9 5.6 10.4 7.1 15 8 10.4 8.9 8.9 10.4 8 15 7.1 10.4 5.6 8.9 1 8 5.6 7.1 7.1 5.6 8 1Z"
        fill="var(--honey)"
      />
    </svg>
  );
}
