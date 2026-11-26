"use client";

import React from "react";
import type { FractionStripSimulation } from "@gaps/contracts";
import { Frac } from "@/components/ui/Frac";

interface FractionStripWidgetProps {
  config: FractionStripSimulation;
  currentParts: number;
  currentShaded: number;
  onChangeParts?: (parts: number) => void;
  onChangeShaded?: (shaded: number) => void;
  readOnly?: boolean;
}

export function FractionStripWidget({
  config,
  currentParts,
  currentShaded,
  onChangeParts,
  onChangeShaded,
  readOnly = false,
}: FractionStripWidgetProps) {
  const parts = Math.max(config.minParts, Math.min(config.maxParts, currentParts));
  const shaded = Math.max(0, Math.min(parts, currentShaded));

  const handleToggleSlice = (index: number) => {
    if (readOnly || !config.allowChangeShaded || !onChangeShaded) return;
    if (index < shaded) {
      onChangeShaded(index);
    } else {
      onChangeShaded(index + 1);
    }
  };

  const handleAdjustParts = (delta: number) => {
    if (readOnly || !config.allowChangeParts || !onChangeParts) return;
    const nextParts = parts + delta;
    if (nextParts >= config.minParts && nextParts <= config.maxParts) {
      onChangeParts(nextParts);
      if (shaded > nextParts && onChangeShaded) {
        onChangeShaded(nextParts);
      }
    }
  };

  const handleAdjustShaded = (delta: number) => {
    if (readOnly || !config.allowChangeShaded || !onChangeShaded) return;
    const nextShaded = shaded + delta;
    if (nextShaded >= 0 && nextShaded <= parts) {
      onChangeShaded(nextShaded);
    }
  };

  return (
    <div
      data-testid="fraction-slicer-widget"
      className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-5"
    >
      {/* Top Banner: Real-time fraction indicator */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-line">
        <div className="flex items-center gap-3.5">
          <div className="min-w-[64px] min-h-[64px] px-3 py-2 rounded-[var(--radius-md)] bg-sky border border-sky-lip flex items-center justify-center text-ink">
            <Frac n={shaded} d={parts} size="lg" />
          </div>

          <div>
            <span className="block font-body text-[13px] font-semibold text-primary-deep">
              Fraction value
            </span>
            <h4 className="font-display font-bold text-ink text-[18px]">
              {shaded}{" "}
              {parts === 1
                ? "whole"
                : parts === 2
                  ? "halves"
                  : parts === 4
                    ? "fourths"
                    : parts === 3
                      ? "thirds"
                      : `${parts}ths`}
            </h4>
            <p className="font-body text-[14px] text-muted tabular-nums">
              {shaded} shaded {shaded === 1 ? "part" : "parts"} out of {parts} equal{" "}
              {parts === 1 ? "part" : "parts"}
            </p>
          </div>
        </div>

        {config.targetFraction && (
          <div className="px-4 py-2 rounded-full bg-honey-soft border border-honey-lip text-honey-ink flex items-center gap-2 font-body text-[14px] font-bold tabular-nums">
            <span>Goal:</span>
            <span>
              {config.targetFraction.n}/{config.targetFraction.d}
            </span>
          </div>
        )}
      </div>

      {/* Interactive Fraction Strip */}
      <div className="space-y-2">
        <div className="flex justify-between items-center font-body text-[13px] font-semibold text-muted px-1 tabular-nums">
          <span>0</span>
          <span>1 whole</span>
        </div>

        <div className="h-16 w-full rounded-[var(--radius-md)] overflow-hidden border-2 border-line bg-empty flex gap-[3px] p-[3px]">
          {Array.from({ length: parts }).map((_, idx) => {
            const isShaded = idx < shaded;
            return (
              <button
                key={idx}
                type="button"
                disabled={readOnly || !config.allowChangeShaded}
                onClick={() => handleToggleSlice(idx)}
                className={`flex-1 h-full rounded-[var(--radius-xs)] flex items-center justify-center transition-colors font-body tabular-nums ${
                  isShaded
                    ? "bg-honey text-ink font-bold border border-honey-deep/25 hover:brightness-98"
                    : "bg-surface text-muted hover:bg-sky font-semibold border border-line/60"
                } ${readOnly || !config.allowChangeShaded ? "cursor-default" : "cursor-pointer"} ui-focus-ring`}
                title={`Slice ${idx + 1} of ${parts} (${isShaded ? "Shaded" : "Unshaded"})`}
              >
                <span className="text-[13px] select-none">1/{parts}</span>
              </button>
            );
          })}
        </div>

        {!readOnly && config.allowChangeShaded && (
          <p className="font-body text-[13px] text-muted text-center pt-1">
            Tap any slice to change shaded parts
          </p>
        )}
      </div>

      {/* Manipulation Controls */}
      {!readOnly && (config.allowChangeParts || config.allowChangeShaded) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-line">
          {config.allowChangeParts && (
            <div className="p-3.5 bg-surface-2 rounded-[var(--radius-md)] border border-line flex items-center justify-between">
              <div>
                <span className="block font-body text-[13px] font-semibold text-muted">
                  Total slices
                </span>
                <p className="font-body font-bold text-[15px] text-ink tabular-nums">
                  {parts} parts
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Decrease parts"
                  disabled={parts <= config.minParts}
                  onClick={() => handleAdjustParts(-1)}
                  className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-[var(--radius-sm)] bg-surface border border-line font-body font-bold text-[18px] text-ink hover:bg-primary-soft disabled:opacity-35 cursor-pointer ui-focus-ring"
                >
                  -
                </button>
                <span className="w-7 text-center font-body font-bold text-[15px] text-ink tabular-nums">
                  {parts}
                </span>
                <button
                  type="button"
                  aria-label="Increase parts"
                  disabled={parts >= config.maxParts}
                  onClick={() => handleAdjustParts(1)}
                  className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-[var(--radius-sm)] bg-surface border border-line font-body font-bold text-[18px] text-ink hover:bg-primary-soft disabled:opacity-35 cursor-pointer ui-focus-ring"
                >
                  +
                </button>
              </div>
            </div>
          )}

          {config.allowChangeShaded && (
            <div className="p-3.5 bg-surface-2 rounded-[var(--radius-md)] border border-line flex items-center justify-between">
              <div>
                <span className="block font-body text-[13px] font-semibold text-muted">
                  Shaded slices
                </span>
                <p className="font-body font-bold text-[15px] text-ink tabular-nums">
                  {shaded} shaded
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Decrease shaded parts"
                  disabled={shaded <= 0}
                  onClick={() => handleAdjustShaded(-1)}
                  className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-[var(--radius-sm)] bg-surface border border-line font-body font-bold text-[18px] text-ink hover:bg-primary-soft disabled:opacity-35 cursor-pointer ui-focus-ring"
                >
                  -
                </button>
                <span className="w-7 text-center font-body font-bold text-[15px] text-ink tabular-nums">
                  {shaded}
                </span>
                <button
                  type="button"
                  aria-label="Increase shaded parts"
                  disabled={shaded >= parts}
                  onClick={() => handleAdjustShaded(1)}
                  className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-[var(--radius-sm)] bg-surface border border-line font-body font-bold text-[18px] text-ink hover:bg-primary-soft disabled:opacity-35 cursor-pointer ui-focus-ring"
                >
                  +
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
