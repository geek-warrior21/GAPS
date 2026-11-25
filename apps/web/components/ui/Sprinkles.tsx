import React from "react";

export interface SprinklesProps {
  className?: string;
}

/**
 * Decorative subtle sprinkles overlay reserved solely for the Home hero,
 * Daily Quest card, and celebration headers. Uses docs/DESIGN.md tokens only.
 */
export function Sprinkles({ className = "" }: SprinklesProps) {
  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full h-full select-none ${className}`}
    >
      {/* 4-point spark (--honey) top-right */}
      <svg x="89%" y="12%" width="18" height="18" viewBox="0 0 18 18" fill="none">
        <path
          d="M9 1 C10.4 7.2 11.8 8.6 17 9 C11.8 10.4 10.4 11.8 9 17 C7.6 11.8 6.2 10.4 1 9 C6.2 8.6 7.6 7.2 9 1 Z"
          fill="var(--honey)"
        />
      </svg>
      {/* 4-point spark (--primary-mid) upper-right */}
      <svg x="76%" y="18%" width="14" height="14" viewBox="0 0 18 18" fill="none">
        <path
          d="M9 1 C10.4 7.2 11.8 8.6 17 9 C11.8 10.4 10.4 11.8 9 17 C7.6 11.8 6.2 10.4 1 9 C6.2 8.6 7.6 7.2 9 1 Z"
          fill="var(--primary-mid)"
        />
      </svg>
      {/* Dot (--tangerine) right-upper */}
      <circle cx="84%" cy="34%" r="3.5" fill="var(--tangerine)" />
      {/* Dot (--sprinkle-blue) bottom-right */}
      <circle cx="93%" cy="82%" r="4.5" fill="var(--sprinkle-blue)" />
      {/* Dot (--honey) lower-right */}
      <circle cx="82%" cy="76%" r="3" fill="var(--honey)" />
    </svg>
  );
}
