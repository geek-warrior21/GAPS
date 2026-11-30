"use client";

import React from "react";
import type { CatalogSuggestionItem } from "@gaps/contracts";
import { WorldIcon } from "./WorldIcon";
import { resolveCategoryTone } from "./world-tokens";

export interface SuggestionRowProps {
  suggestion: CatalogSuggestionItem;
  aiAllowed: boolean;
  disabled?: boolean;
  onSelect: (suggestion: CatalogSuggestionItem) => void;
  className?: string;
}

/** Suggested starter row shared across Home, /worlds/new, and /welcome. */
export function SuggestionRow({
  suggestion,
  aiAllowed,
  disabled = false,
  onSelect,
  className = "",
}: SuggestionRowProps) {
  const tone = resolveCategoryTone(suggestion.colour);
  const needsAi = suggestion.kind === "explore_topic" && !aiAllowed;

  return (
    <button
      type="button"
      disabled={disabled || needsAi}
      onClick={() => onSelect(suggestion)}
      data-testid={`suggestion-row-${suggestion.id}`}
      className={`min-h-[76px] w-full text-left rounded-[var(--radius-md)] border-2 border-line bg-surface hover:border-primary p-3.5 flex items-start justify-between gap-3 transition-colors cursor-pointer disabled:opacity-55 ui-focus-ring ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={`w-10 h-10 rounded-[var(--radius-md)] border ${tone.iconBg} ${tone.border} ${tone.text} inline-flex items-center justify-center shrink-0`}
        >
          <WorldIcon icon={suggestion.icon} size={20} />
        </span>
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`font-body text-[12px] font-bold ${tone.text}`}>
              {suggestion.categoryTitle}
            </span>
            {needsAi && (
              <span className="rounded-[var(--radius-xs)] bg-surface-2 border border-line px-1.5 py-0.5 font-body text-[11px] font-semibold text-muted">
                Needs AI help
              </span>
            )}
          </div>
          <h3 className="font-display font-bold text-[17px] leading-snug text-ink">
            {suggestion.title}
          </h3>
          <p className="font-body text-[13px] text-muted line-clamp-2">{suggestion.description}</p>
        </div>
      </div>

      <span
        aria-hidden="true"
        className="font-body text-[14px] font-bold text-primary shrink-0 self-center"
      >
        + Add
      </span>
    </button>
  );
}
