"use client";

import React from "react";
import type { VisualSpecDto } from "@gaps/contracts";

interface VisualViewerProps {
  visual?: VisualSpecDto | null;
  className?: string;
  compactBar?: boolean;
}

/**
 * Renders deterministic mathematical visual models (fraction bars, number lines, area models)
 * using docs/DESIGN.md tokens only (--honey, --primary-light, --empty, --ink, --muted).
 */
export function VisualViewer({ visual, className = "", compactBar = false }: VisualViewerProps) {
  if (!visual) {
    return null;
  }

  switch (visual.type) {
    case "fraction_bar": {
      const barHeightClass = compactBar ? "h-[18px]" : "h-[20px] md:h-[40px]";
      return (
        <div className={`flex flex-col gap-3 w-full max-w-[460px] mx-auto ${className}`}>
          {visual.bars.map((bar, bIdx) => {
            const fillClass = bIdx === 0 ? "bg-honey" : "bg-primary-light";
            const shadedCount = bar.highlightUnknown ? 0 : Math.min(bar.shaded, bar.parts);
            const ariaDesc = bar.highlightUnknown
              ? `${bar.label ? `${bar.label}: ` : ""}${bar.parts} equal parts, amount to find`
              : `${bar.label ? `${bar.label}: ` : ""}${shadedCount} out of ${bar.parts} equal parts shaded`;

            return (
              <div key={bIdx} className="space-y-1">
                {bar.label ? (
                  <p className="font-body text-[13px] font-semibold text-muted leading-[1.3]">
                    {bar.label}
                  </p>
                ) : null}
                <div
                  role="img"
                  aria-label={ariaDesc}
                  data-unknown={bar.highlightUnknown ? "true" : undefined}
                  className={`flex ${barHeightClass} w-full gap-[3px] rounded-[6px] md:rounded-[12px] overflow-hidden bg-surface ${
                    bar.highlightUnknown ? "ring-2 ring-dashed ring-muted/60" : ""
                  }`}
                >
                  {Array.from({ length: bar.parts }).map((_, i) => {
                    const isShaded = !bar.highlightUnknown && i < bar.shaded;
                    return (
                      <div
                        key={i}
                        data-shaded={isShaded ? "true" : "false"}
                        className={`flex-1 flex items-center justify-center transition-colors ${
                          isShaded ? fillClass : "bg-empty"
                        }`}
                      >
                        {bar.highlightUnknown ? (
                          <span
                            aria-hidden="true"
                            className="font-body font-bold text-[12px] md:text-[14px] text-muted select-none leading-none"
                          >
                            ?
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    case "number_line": {
      const min = visual.min;
      const max = visual.max;
      const span = Math.max(1, max - min);
      const divisions = Math.max(1, visual.divisions);
      const totalTicks = span * divisions;

      const svgWidth = 420;
      const padX = 28;
      const axisWidth = svgWidth - padX * 2;
      const axisY = 58;

      const toX = (num: number) => padX + ((num - min) / span) * axisWidth;

      const markerDescriptions = (visual.markers ?? [])
        .map((m) => (m.label ? `Point ${m.label}` : "Point plotted on the number line"))
        .join(", ");
      const ariaDesc = `Number line from ${min} to ${max} split into ${divisions} equal parts${
        markerDescriptions ? `. ${markerDescriptions}` : ""
      }`;

      return (
        <div
          className={`w-full max-w-[460px] mx-auto px-2 py-2 bg-surface-2 rounded-[var(--radius-md)] border border-line ${className}`}
        >
          <svg
            viewBox={`0 0 ${svgWidth} 94`}
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label={ariaDesc}
          >
            {/* Base horizontal axis */}
            <line
              x1={padX}
              y1={axisY}
              x2={svgWidth - padX}
              y2={axisY}
              stroke="var(--ink)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />

            {/* Ticks and whole number labels */}
            {Array.from({ length: totalTicks + 1 }).map((_, idx) => {
              const val = min + idx / divisions;
              const x = toX(val);
              const isWhole = idx % divisions === 0;
              return (
                <g key={idx}>
                  <line
                    x1={x}
                    y1={isWhole ? axisY - 10 : axisY - 5}
                    x2={x}
                    y2={isWhole ? axisY + 10 : axisY + 5}
                    stroke={isWhole ? "var(--ink)" : "var(--muted)"}
                    strokeWidth={isWhole ? "2" : "1.5"}
                  />
                  {isWhole ? (
                    <text
                      x={x}
                      y={axisY + 26}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill="var(--muted)"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {val}
                    </text>
                  ) : null}
                </g>
              );
            })}

            {/* Jump arcs */}
            {visual.jumps?.map((jump, jIdx) => {
              const fromVal = jump.from.n / jump.from.d;
              const toVal = jump.to.n / jump.to.d;
              const x1 = toX(fromVal);
              const x2 = toX(toVal);
              const midX = (x1 + x2) / 2;
              const arcPeakY = axisY - 34;

              return (
                <g key={jIdx}>
                  <path
                    d={`M ${x1} ${axisY} Q ${midX} ${arcPeakY} ${x2} ${axisY}`}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth="2"
                    strokeDasharray="4,3"
                  />
                  {jump.label ? (
                    <text
                      x={midX}
                      y={arcPeakY + 8}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fill="var(--primary-deep)"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {jump.label}
                    </text>
                  ) : null}
                </g>
              );
            })}

            {/* Markers */}
            {visual.markers?.map((m, mIdx) => {
              const val = m.value.n / m.value.d;
              const x = toX(val);
              const markerColor = mIdx === 0 ? "var(--honey)" : "var(--primary)";
              return (
                <g key={mIdx}>
                  <circle
                    cx={x}
                    cy={axisY}
                    r="6"
                    fill={markerColor}
                    stroke="var(--ink)"
                    strokeWidth="2"
                  />
                  {m.label ? (
                    <text
                      x={x}
                      y={axisY - 14}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill="var(--ink)"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {m.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      );
    }

    case "area_model": {
      const { rows, cols, shadedRows, shadedCols } = visual;
      const ariaDesc = `Area model grid with ${rows} rows and ${cols} columns. ${shadedRows} rows and ${shadedCols} columns shaded.`;

      return (
        <div className={`w-full max-w-[300px] mx-auto ${className}`}>
          <div
            role="img"
            aria-label={ariaDesc}
            className="grid gap-[3px] p-1 bg-surface rounded-[6px] md:rounded-[12px] border border-line aspect-[4/3] overflow-hidden"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
            }}
          >
            {Array.from({ length: rows * cols }).map((_, idx) => {
              const r = Math.floor(idx / cols);
              const c = idx % cols;
              const isRowShaded = r < shadedRows;
              const isColShaded = c < shadedCols;

              let cellBg = "bg-empty";
              if (isRowShaded && isColShaded) {
                cellBg = "bg-primary";
              } else if (isRowShaded) {
                cellBg = "bg-honey";
              } else if (isColShaded) {
                cellBg = "bg-primary-light";
              }

              return <div key={idx} className={`rounded-[3px] ${cellBg}`} />;
            })}
          </div>
          <p className="mt-2 font-body text-[13px] font-semibold text-muted text-center">
            {rows} rows × {cols} columns
          </p>
        </div>
      );
    }

    default:
      return null;
  }
}
