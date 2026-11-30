"use client";

import React from "react";
import { WorldIcon } from "./WorldIcon";
import { resolveCategoryTone } from "./world-tokens";

export interface WorldChipProps {
  title: string;
  icon: string;
  colour: string;
  categoryTitle?: string;
  size?: "sm" | "md";
  className?: string;
}

/** Compact world badge pairing category colour token, icon, and world title. */
export function WorldChip({
  title,
  icon,
  colour,
  categoryTitle,
  size = "sm",
  className = "",
}: WorldChipProps) {
  const tone = resolveCategoryTone(colour);
  const padClass = size === "md" ? "px-3 py-1.5 text-[14px]" : "px-2.5 py-1 text-[12px]";
  const iconSize = size === "md" ? 16 : 14;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border ${tone.tintBg} ${tone.border} ${tone.text} font-body font-bold leading-none max-w-full ${padClass} ${className}`}
    >
      <WorldIcon icon={icon} size={iconSize} />
      <span className="truncate">{title}</span>
      {categoryTitle ? <span className="sr-only">({categoryTitle})</span> : null}
    </span>
  );
}
