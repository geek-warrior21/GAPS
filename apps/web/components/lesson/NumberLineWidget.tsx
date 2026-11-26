"use client";

import React, { useRef, useCallback } from "react";
import type { NumberLineActivityConfig, NumberLineSimulation } from "@gaps/contracts";
import { SparkIcon } from "@/components/ui/SparksStar";

function ChevronLeftIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function ResetArrowIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

export type NumberLineWidgetConfig =
  NumberLineActivityConfig | (NumberLineSimulation & { type?: "number_line" });

interface NumberLineWidgetProps {
  config: NumberLineWidgetConfig;
  currentPosition: number;
  hops: number[];
  onPositionChange: (newPosition: number, direction: "left" | "right" | "jump" | "reset") => void;
  disabled?: boolean;
}

export function NumberLineWidget({
  config,
  currentPosition,
  hops,
  onPositionChange,
  disabled = false,
}: NumberLineWidgetProps) {
  const min = config.min ?? -10;
  const max = config.max ?? 10;
  const start = config.start;
  const stepSize = config.stepSize ?? 1;
  const allowedMovement = config.allowedMovement ?? "both";
  const target = config.target;

  const containerRef = useRef<HTMLDivElement>(null);

  const canMoveLeft =
    !disabled &&
    (allowedMovement === "both" || allowedMovement === "left_only") &&
    currentPosition - stepSize >= min;

  const canMoveRight =
    !disabled &&
    (allowedMovement === "both" || allowedMovement === "right_only") &&
    currentPosition + stepSize <= max;

  const handleStepLeft = useCallback(() => {
    if (!canMoveLeft) return;
    onPositionChange(currentPosition - stepSize, "left");
  }, [canMoveLeft, currentPosition, stepSize, onPositionChange]);

  const handleStepRight = useCallback(() => {
    if (!canMoveRight) return;
    onPositionChange(currentPosition + stepSize, "right");
  }, [canMoveRight, currentPosition, stepSize, onPositionChange]);

  const handleReset = useCallback(() => {
    if (disabled) return;
    onPositionChange(start, "reset");
  }, [disabled, start, onPositionChange]);

  const isPositionAllowed = useCallback(
    (pos: number) => {
      if (pos < min || pos > max) return false;
      if (allowedMovement === "right_only" && pos < start) return false;
      if (allowedMovement === "left_only" && pos > start) return false;
      return true;
    },
    [min, max, allowedMovement, start],
  );

  const handleTickClick = useCallback(
    (val: number) => {
      if (disabled || !isPositionAllowed(val)) return;
      if (val === currentPosition) return;
      const dir = val > currentPosition ? "right" : "left";
      onPositionChange(val, dir);
    },
    [disabled, isPositionAllowed, currentPosition, onPositionChange],
  );

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (disabled) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleStepLeft();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleStepRight();
      } else if (e.key === "Home") {
        e.preventDefault();
        handleReset();
      } else if (e.key === "End") {
        e.preventDefault();
        if (canMoveRight && isPositionAllowed(max)) {
          onPositionChange(max, "jump");
        }
      }
    },
    [
      disabled,
      handleStepLeft,
      handleStepRight,
      handleReset,
      canMoveRight,
      isPositionAllowed,
      max,
      onPositionChange,
    ],
  );

  const totalSpan = max - min;
  const getPercent = (val: number) => ((val - min) / totalSpan) * 100;

  // All integer ticks
  const ticks: number[] = [];
  for (let i = min; i <= max; i += stepSize) {
    ticks.push(i);
  }

  const delta = currentPosition - start;
  const crossedZero =
    (start < 0 && currentPosition >= 0) ||
    (start > 0 && currentPosition <= 0) ||
    currentPosition === 0;

  // Pairwise hops for visual arcs
  const hopArcs: Array<{ from: number; to: number; key: string }> = [];
  for (let i = 0; i < hops.length - 1; i++) {
    const from = hops[i]!;
    const to = hops[i + 1]!;
    hopArcs.push({ from, to, key: `hop_${i}_${from}_${to}` });
  }

  // Pointer drag along the number line
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    const rawVal = min + ratio * totalSpan;
    const snapped = Math.round((rawVal - min) / stepSize) * stepSize + min;
    if (isPositionAllowed(snapped)) {
      handleTickClick(snapped);
    }
  };

  return (
    <div
      ref={containerRef}
      tabIndex={disabled ? -1 : 0}
      role="slider"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={currentPosition}
      aria-label="Interactive Number Line"
      onKeyDown={handleKeyDown}
      className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-6 ui-focus-ring select-none"
    >
      {/* Top Status & Metrics Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-line">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <div className="px-3 py-1.5 rounded-xl bg-surface-2 border border-line text-ink flex items-center gap-1.5">
            <span className="text-muted font-medium">Start:</span>
            <span className="font-extrabold text-primary">{start}</span>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-surface-2 border border-line text-ink flex items-center gap-1.5">
            <span className="text-muted font-medium">Movement:</span>
            <span
              data-testid="number-line-movement-delta"
              className={`font-extrabold ${
                delta > 0 ? "text-green-ink" : delta < 0 ? "text-orange-ink" : "text-ink"
              }`}
            >
              {delta > 0 ? `+${delta} right` : delta < 0 ? `${delta} left` : "0 steps"}
            </span>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/20 text-primary flex items-center gap-1.5">
            <span className="text-primary/70 font-medium">Position:</span>
            <span data-testid="number-line-current-position" className="font-black text-sm">
              {currentPosition > 0 ? `+${currentPosition}` : currentPosition}
            </span>
          </div>

          {target !== undefined && (
            <div className="px-3 py-1.5 rounded-xl bg-sky border border-sky-lip text-ink flex items-center gap-1.5">
              <span className="text-muted-on-sky font-medium">Target:</span>
              <span className="font-extrabold">{target > 0 ? `+${target}` : target}</span>
            </div>
          )}
        </div>

        {/* Zero Crossing Indicator */}
        {crossedZero && (
          <div
            data-testid="number-line-zero-banner"
            className="px-3 py-1 rounded-full bg-honey-soft border border-honey-lip text-honey-ink font-body text-[13px] font-bold flex items-center gap-1.5"
          >
            <SparkIcon size={14} />
            <span>
              {currentPosition === 0
                ? "At zero (0)"
                : start < 0 && currentPosition > 0
                  ? "Crossed 0 into positive numbers"
                  : "Crossed 0 into negative numbers"}
            </span>
          </div>
        )}
      </div>

      {/* Interactive Number Line Visualization */}
      <div className="relative pt-12 pb-8 px-4 sm:px-6">
        {/* SVG Hop Arcs Overlay */}
        <svg
          aria-hidden="true"
          className="absolute inset-x-4 sm:inset-x-6 top-0 w-[calc(100%-2rem)] sm:w-[calc(100%-3rem)] h-12 overflow-visible pointer-events-none"
          preserveAspectRatio="none"
          viewBox="0 0 100 48"
        >
          <defs>
            <marker
              id="arrow-right"
              viewBox="0 0 6 6"
              refX="5"
              refY="3"
              markerWidth="4"
              markerHeight="4"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 6 3 L 0 6 z" fill="var(--primary)" />
            </marker>
            <marker
              id="arrow-left"
              viewBox="0 0 6 6"
              refX="1"
              refY="3"
              markerWidth="4"
              markerHeight="4"
              orient="auto"
            >
              <path d="M 6 0 L 0 3 L 6 6 z" fill="var(--primary)" />
            </marker>
          </defs>

          {hopArcs.map(({ from, to, key }) => {
            const x1 = getPercent(from);
            const x2 = getPercent(to);
            const midX = (x1 + x2) / 2;
            const dist = Math.abs(x2 - x1);
            // Arc height scales with distance between steps, min 16, max 40
            const arcHeight = Math.min(42, Math.max(16, dist * 0.9));
            const yStart = 46;
            const yPeak = yStart - arcHeight;
            const pathD = `M ${x1} ${yStart} Q ${midX} ${yPeak} ${x2} ${yStart}`;
            const isRight = to > from;

            return (
              <g key={key}>
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth="2"
                  strokeDasharray="none"
                  markerEnd={isRight ? "url(#arrow-right)" : "url(#arrow-left)"}
                  opacity="0.85"
                />
              </g>
            );
          })}
        </svg>

        {/* Clickable / Draggable Track Area */}
        <div
          data-testid="number-line-track"
          onPointerDown={handlePointerDown}
          className="relative h-12 flex items-center cursor-pointer touch-none"
          style={{ touchAction: "pan-y" }}
        >
          {/* Main Horizontal Axis Line */}
          <div className="absolute inset-x-0 h-1 bg-ink/25 rounded-full" />

          {/* Ticks and Markers */}
          {ticks.map((val) => {
            const pct = getPercent(val);
            const isZero = val === 0;
            const isStart = val === start;
            const isTarget = target !== undefined && val === target;
            const isAllowed = isPositionAllowed(val);

            return (
              <div
                key={val}
                style={{ left: `${pct}%` }}
                className="absolute -translate-x-1/2 flex flex-col items-center"
              >
                {/* Tick Mark */}
                <div
                  className={`w-0.5 transition-all ${
                    isZero ? "h-6 bg-primary w-1 rounded-full shadow-xs -mt-1" : "h-3.5 bg-ink/40"
                  }`}
                />

                {/* Tick Label */}
                <span
                  data-testid={`number-line-tick-${val}`}
                  className={`mt-2 min-h-[28px] flex items-center justify-center font-body text-xs font-bold tabular-nums select-none pointer-events-none ${
                    isZero
                      ? "text-primary font-black scale-110"
                      : isStart
                        ? "text-primary font-extrabold"
                        : "text-muted"
                  } ${!isAllowed ? "opacity-30" : ""}`}
                >
                  {val}
                </span>

                {/* Start Flag */}
                {isStart && (
                  <div className="absolute -top-6 -translate-x-1/2 left-1/2 px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-primary-soft text-primary-deep font-body text-[13px] font-bold whitespace-nowrap">
                    Start
                  </div>
                )}

                {/* Target Flag */}
                {isTarget && (
                  <div className="absolute -bottom-7 -translate-x-1/2 left-1/2 px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-primary-soft text-primary-deep border border-primary-tint font-body text-[13px] font-bold whitespace-nowrap">
                    Target
                  </div>
                )}
              </div>
            );
          })}

          {/* Position Thumb Marker */}
          <div
            data-testid="number-line-thumb"
            style={{ left: `${getPercent(currentPosition)}%` }}
            className="absolute -translate-x-1/2 w-8 h-8 rounded-full bg-primary text-white border-2 border-surface shadow-md flex items-center justify-center font-body font-bold text-xs tabular-nums transition-all pointer-events-none z-10 scale-110 ring-4 ring-primary/25"
          >
            {currentPosition}
          </div>
        </div>
      </div>

      {/* Interaction Controls: Move Left, Reset, Move Right */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line">
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="number-line-step-left"
            disabled={!canMoveLeft}
            onClick={handleStepLeft}
            aria-label="Move left on the number line"
            className="min-h-[44px] min-w-[44px] px-4 py-2 bg-surface hover:bg-surface-2 text-ink border-2 border-line rounded-[var(--radius-md)] font-body text-[14px] font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 ui-focus-ring tabular-nums"
          >
            <ChevronLeftIcon />
            <span>Move left ({stepSize})</span>
          </button>

          <button
            type="button"
            data-testid="number-line-step-right"
            disabled={!canMoveRight}
            onClick={handleStepRight}
            aria-label="Move right on the number line"
            className="min-h-[44px] min-w-[44px] px-4 py-2 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[14px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 ui-focus-ring tabular-nums"
          >
            <span>Move right ({stepSize})</span>
            <ChevronRightIcon />
          </button>
        </div>

        <button
          type="button"
          data-testid="number-line-reset"
          disabled={disabled || currentPosition === start}
          onClick={handleReset}
          aria-label="Reset to start on the number line"
          className="min-h-[44px] min-w-[44px] px-3.5 py-2 bg-surface hover:bg-surface-2 text-muted hover:text-ink border-2 border-line rounded-[var(--radius-md)] font-body text-[14px] font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 ui-focus-ring"
        >
          <ResetArrowIcon />
          <span>Reset</span>
        </button>
      </div>
    </div>
  );
}
