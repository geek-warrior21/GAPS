"use client";

import React from "react";
import type { WorldsHomeResponse } from "@gaps/contracts";

export interface WeekRhythmStripProps {
  days: WorldsHomeResponse["weekRhythm"];
  className?: string;
}

/** 7-day Asia/Kolkata learning rhythm indicator pill bar. */
export function WeekRhythmStrip({ days, className = "" }: WeekRhythmStripProps) {
  return (
    <div
      data-testid="week-rhythm-strip"
      className={`inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-line bg-surface px-3 py-1.5 ${className}`}
      aria-label="Weekly learning rhythm"
    >
      <span className="font-body text-[13px] font-semibold text-muted mr-1">This week</span>
      {days.map((day, idx) => {
        const isToday = idx === days.length - 1;
        return (
          <div
            key={day.date}
            title={day.date}
            className={`w-7 h-7 rounded-full inline-flex items-center justify-center font-body text-[12px] font-bold transition-colors ${
              day.active
                ? "bg-green-soft border border-green-line text-green-ink"
                : isToday
                  ? "bg-primary-soft border border-primary-light text-primary-deep"
                  : "bg-surface-2 text-muted"
            }`}
          >
            {day.label}
          </div>
        );
      })}
    </div>
  );
}
