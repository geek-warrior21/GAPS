"use client";

import React from "react";
import type { QuestDto } from "@gaps/contracts";

interface QuestCardProps {
  quest: QuestDto;
  onStartQuest?: () => void;
  className?: string;
}

export function QuestCard({ quest, onStartQuest, className = "" }: QuestCardProps) {
  const completedSlots = quest.slots.filter((s) => s.completed).length;
  const isCompleted = quest.status === "completed" || completedSlots === quest.slots.length;

  return (
    <div
      className={`p-5 bg-surface rounded-[var(--radius-lg)] border border-line shadow-[0_2px_0_var(--line)] space-y-4 ${className}`}
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-display font-bold text-ink text-[20px] leading-tight">
            Today&apos;s quest
          </h3>
          <p className="font-body text-[13px] text-muted">Complete 3 steps for bonus Sparks</p>
        </div>

        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-honey-soft border border-honey-lip text-honey-ink font-body font-bold text-[13px]">
          <span>+10 Sparks</span>
        </div>
      </div>

      {/* 3 Slots */}
      <div className="space-y-2.5">
        {quest.slots.map((slot, idx) => {
          const slotLabel =
            slot.kind === "review" ? "Review" : slot.kind === "learn" ? "Practice" : "Stretch";
          return (
            <div
              key={slot.slotId}
              className={`p-3 rounded-[var(--radius-sm)] border flex items-center justify-between transition-colors ${
                slot.completed
                  ? "bg-green-soft border-green-line text-ink"
                  : "bg-surface-2 border-line text-ink"
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-body font-bold text-[13px] ${
                    slot.completed
                      ? "bg-green-ink text-white"
                      : "bg-surface border-2 border-line text-muted"
                  }`}
                >
                  {slot.completed ? (
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  ) : (
                    idx + 1
                  )}
                </div>
                <div>
                  <div className="font-body text-[14px] font-bold text-ink">{slot.title}</div>
                  <div className="font-body text-[13px] text-muted">{slotLabel}</div>
                </div>
              </div>

              {slot.completed ? (
                <span className="font-body text-[13px] font-bold text-green-ink px-2.5 py-0.5 rounded-full bg-green-soft border border-green-line">
                  Done
                </span>
              ) : (
                <span className="font-body text-[13px] font-bold text-muted px-2.5 py-0.5 rounded-full bg-surface border border-line">
                  Ready
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Progress & Action */}
      <div className="pt-1 flex items-center justify-between">
        <div className="font-body text-[13px] font-bold text-muted">
          Progress: <span className="text-ink">{completedSlots}</span> of {quest.slots.length} done
        </div>

        {onStartQuest && !isCompleted && (
          <button
            type="button"
            onClick={onStartQuest}
            className="min-h-[44px] px-4 py-2 bg-primary text-white font-body text-[14px] font-bold rounded-[var(--radius-md)] hover:bg-primary-deep shadow-[0_3px_0_var(--primary-deep)] transition-all cursor-pointer ui-focus-ring"
          >
            Start quest
          </button>
        )}

        {isCompleted && (
          <div className="font-body text-[13px] font-bold text-green-ink flex items-center gap-1">
            <span>Quest done!</span>
          </div>
        )}
      </div>
    </div>
  );
}
