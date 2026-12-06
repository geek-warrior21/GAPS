"use client";

import React from "react";
import type { MyMapWorldDto } from "@gaps/contracts";
import { WorldIcon } from "./WorldIcon";
import { resolveCategoryTone } from "./world-tokens";
import mapMessages from "@/messages/groups/map.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { map: mapMessages };

export interface WorldIslandProps {
  world: MyMapWorldDto;
  radius: number;
  cx: number;
  cy: number;
  index?: number;
  zooming?: boolean;
  onOpen: (world: MyMapWorldDto) => void;
}

/** Concepts with AI-checked practice (E2), shown apart from mastery counts (§A20.9). */
function practicedCount(world: MyMapWorldDto): number {
  const p = world.practiceCounts;
  return p ? p.explored + p.practising + p.confident : 0;
}

function summarizeStatusLabel(world: MyMapWorldDto): string {
  const { retained, demonstrated, developing, needsSupport, total } = world.counts;
  const parts: string[] = [];
  if (retained > 0) parts.push(`${retained} locked in`);
  if (demonstrated > 0) parts.push(`${demonstrated} can do`);
  if (developing > 0) parts.push(`${developing} getting there`);
  if (needsSupport > 0) parts.push(`${needsSupport} needs practice`);
  if (parts.length === 0) return `${total} skills to explore`;
  return `${total} skills: ${parts.join(", ")}`;
}

/**
 * Interactive island node placed on My Map. Pairs category colour tint + icon + label
 * and renders concept-state summary dots around the world title.
 */
export function WorldIsland({
  world,
  radius,
  cx,
  cy,
  index = 0,
  zooming = false,
  onOpen,
}: WorldIslandProps) {
  const tone = resolveCategoryTone(world.colour);
  const diameter = radius * 2;
  const isPaused = world.status === "paused";
  const isPreparing = world.courseStatus === "preparing";

  const doneCount = world.counts.retained + world.counts.demonstrated;
  const totalDots = Math.min(8, Math.max(1, world.counts.total));
  const dotStates: Array<"done" | "dev" | "support" | "idle"> = [];

  for (let i = 0; i < totalDots; i++) {
    const ratio = (i + 0.5) / totalDots;
    const total = Math.max(1, world.counts.total);
    const doneRatio = doneCount / total;
    const devRatio = (doneCount + world.counts.developing) / total;
    const supRatio = (doneCount + world.counts.developing + world.counts.needsSupport) / total;
    if (ratio <= doneRatio) dotStates.push("done");
    else if (ratio <= devRatio) dotStates.push("dev");
    else if (ratio <= supRatio) dotStates.push("support");
    else dotStates.push("idle");
  }

  return (
    <button
      type="button"
      data-testid={`world-island-${world.id}`}
      onClick={() => onOpen(world)}
      style={{
        left: cx - radius,
        top: cy - radius,
        width: diameter,
        height: diameter,
        animationDelay: `${(index % 7) * 0.45}s`,
      }}
      className={`island-float absolute rounded-full border-2 ${
        isPaused ? "border-dashed bg-surface-2" : tone.tintBg
      } ${tone.border} shadow-sm flex flex-col items-center justify-center text-center px-3 py-2 gap-1.5 transition-transform duration-200 hover:scale-[1.03] ui-focus-ring cursor-pointer ${
        zooming ? "scale-110 z-20" : "z-10"
      }`}
    >
      <span
        className={`w-9 h-9 rounded-full border ${tone.iconBg} ${tone.border} ${tone.text} inline-flex items-center justify-center shrink-0`}
      >
        <WorldIcon icon={world.icon} size={18} />
      </span>

      <span className="font-display font-bold text-[14px] leading-tight text-ink line-clamp-2 max-w-[92%]">
        {world.title}
      </span>

      {isPreparing ? (
        <span className="font-body text-[11px] font-semibold text-primary-deep">
          Getting ready…
        </span>
      ) : (
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          {dotStates.map((st, idx) => (
            <span
              key={idx}
              className={`w-2 h-2 rounded-full ${
                st === "done"
                  ? "bg-green"
                  : st === "dev"
                    ? "bg-primary-mid"
                    : st === "support"
                      ? "bg-orange"
                      : "bg-surface border border-line"
              }`}
            />
          ))}
        </span>
      )}

      {(world.refreshCount ?? 0) > 0 && (
        <span
          className="rounded-[var(--radius-xs)] bg-orange-soft border border-feedback-line px-1.5 py-0.5 font-body text-[10px] font-bold text-orange-ink leading-none"
          data-testid="island-refresh"
        >
          {messages.map.refreshThis}
        </span>
      )}

      {practicedCount(world) > 0 && (
        <span
          className="rounded-[var(--radius-xs)] border-2 border-primary bg-surface px-1.5 py-0.5 font-body text-[10px] font-bold text-primary-deep leading-none"
          data-testid="island-ai-checked"
        >
          {practicedCount(world)} {messages.map.aiChecked}
        </span>
      )}

      {isPaused && (
        <span className="rounded-[var(--radius-xs)] bg-orange-soft border border-feedback-line px-1.5 py-0.5 font-body text-[10px] font-bold text-orange-ink leading-none">
          Taking a break
        </span>
      )}
      <span className="sr-only">, {summarizeStatusLabel(world)}</span>
    </button>
  );
}
