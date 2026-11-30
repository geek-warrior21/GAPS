"use client";

import React from "react";
import type { QuestSlot } from "@gaps/contracts";
import { WorldChip } from "./WorldChip";

export interface QuestSlotRowProps {
  slot: QuestSlot;
  className?: string;
}

/** One item slot inside Today's Quest pairing its activity kind badge, skill title, and WorldChip. */
export function QuestSlotRow({ slot, className = "" }: QuestSlotRowProps) {
  const isStretch = slot.kind === "stretch" || slot.kind === "challenge";
  const kindLabel = slot.kind === "review" ? "Review" : isStretch ? "Stretch" : "Practice";
  const kindClasses =
    slot.kind === "review"
      ? "bg-green-soft text-green-ink border-green-line"
      : isStretch
        ? "bg-honey-soft text-honey-ink border-honey-lip"
        : "bg-primary-soft text-primary-deep border-sky-lip";

  return (
    <div
      data-testid={`quest-slot-${slot.slotId}`}
      className={`rounded-[var(--radius-md)] border border-line/80 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
        slot.completed ? "bg-surface-2" : "bg-surface"
      } ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`inline-flex items-center gap-1 rounded-[var(--radius-xs)] border px-2 py-0.5 font-body text-[12px] font-bold shrink-0 ${kindClasses}`}
        >
          {slot.completed ? "Done" : kindLabel}
        </span>
        <span className="font-body text-[14px] font-semibold text-ink truncate">{slot.title}</span>
      </div>

      {slot.worldTitle && (
        <WorldChip
          title={slot.worldTitle}
          icon={slot.worldIcon ?? "star-spark"}
          colour={slot.worldColour ?? "primary"}
          size="sm"
        />
      )}
    </div>
  );
}
