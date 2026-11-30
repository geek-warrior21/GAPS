"use client";

import React from "react";
import type { CategoryDto } from "@gaps/contracts";
import { WorldIcon } from "./WorldIcon";
import { resolveCategoryTone } from "./world-tokens";

export interface CategoryTileProps {
  category: CategoryDto;
  selected?: boolean;
  onSelect: (category: CategoryDto) => void;
  className?: string;
}

/** Accessible category filter tile pairing brand colour tint, vector icon, and label. */
export function CategoryTile({
  category,
  selected = false,
  onSelect,
  className = "",
}: CategoryTileProps) {
  const tone = resolveCategoryTone(category.colour);

  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid={`category-tile-${category.id}`}
      onClick={() => onSelect(category)}
      className={`min-h-[56px] w-full text-left rounded-[var(--radius-md)] border-2 p-3 flex items-center gap-2.5 transition-colors cursor-pointer ui-focus-ring ${
        selected
          ? `${tone.tintBg} border-primary shadow-sm`
          : `bg-surface border-line hover:${tone.tintBg}`
      } ${className}`}
    >
      <span
        className={`w-9 h-9 rounded-[var(--radius-sm)] border ${tone.iconBg} ${tone.border} ${tone.text} inline-flex items-center justify-center shrink-0`}
      >
        <WorldIcon icon={category.icon} size={18} />
      </span>
      <span className="min-w-0">
        <span className="block font-body text-[14px] font-bold text-ink truncate">
          {category.title}
        </span>
        <span className="block font-body text-[12px] font-semibold text-muted">
          {category.group === "school" ? "School" : "Explore"}
        </span>
      </span>
    </button>
  );
}
