import React from "react";

export interface AvatarProps {
  initial: string;
  label?: string;
  className?: string;
}

/**
 * 42px student avatar circle with Noto Sans 700 initial in --ink.
 * Maps strictly to docs/DESIGN.md tangerine tokens (--tangerine-soft bg, 2px --tangerine border).
 */
export function Avatar({ initial, label, className = "" }: AvatarProps) {
  const glyph = initial.trim().slice(0, 1).toUpperCase() || "G";
  const a11yProps = label
    ? { role: "img" as const, "aria-label": label }
    : { "aria-hidden": true as const };

  return (
    <span
      className={`inline-flex items-center justify-center w-[42px] h-[42px] rounded-full bg-tangerine-soft border-2 border-tangerine font-body font-bold text-[19px] leading-none text-ink select-none shrink-0 ${className}`}
      {...a11yProps}
    >
      {glyph}
    </span>
  );
}
