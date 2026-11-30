"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import type { VisualSpecDto } from "@gaps/contracts";
import type {
  MediaImageContent,
  MediaImageProps,
  VisualAreaModelProps,
  VisualBarChartContent,
  VisualBarChartProps,
  VisualFlowContent,
  VisualFlowProps,
  VisualFractionBarProps,
  VisualNumberLineProps,
  VisualTableContent,
  VisualTableProps,
  VisualTimelineContent,
  VisualTimelineProps,
} from "@gaps/registry";
import { Card } from "@/components/ui/Card";
import type { ScreenRenderContext } from "../types";
import { VisualInline } from "./VisualInline";

function VisualSplitFallback() {
  return (
    <div
      data-testid="screen-visual-loading"
      className="min-h-[80px] rounded-[var(--radius-md)] bg-surface-2 border border-line"
      aria-hidden="true"
    />
  );
}

const DynamicTable = dynamic(() => import("./VisualExtras").then((m) => m.VisualTableInner), {
  ssr: true,
  loading: VisualSplitFallback,
});
const DynamicBarChart = dynamic(() => import("./VisualExtras").then((m) => m.VisualBarChartInner), {
  ssr: true,
  loading: VisualSplitFallback,
});
const DynamicTimeline = dynamic(() => import("./VisualExtras").then((m) => m.VisualTimelineInner), {
  ssr: true,
  loading: VisualSplitFallback,
});
const DynamicFlow = dynamic(() => import("./VisualExtras").then((m) => m.VisualFlowInner), {
  ssr: true,
  loading: VisualSplitFallback,
});
const DynamicMediaImage = dynamic(() => import("./VisualExtras").then((m) => m.MediaImageInner), {
  ssr: true,
  loading: VisualSplitFallback,
});

function AlternativeBanner({
  text,
  screenReader,
}: {
  readonly text?: string;
  readonly screenReader: boolean;
}) {
  if (!text) return null;
  if (screenReader) {
    return (
      <p
        data-testid="screen-visual-alt-visible"
        className="font-body text-[14px] font-semibold text-text bg-surface-2 border border-line rounded-[var(--radius-sm)] px-3 py-2"
      >
        {text}
      </p>
    );
  }
  return <p className="sr-only">{text}</p>;
}

export function VisualFractionBarScreen({
  props,
  content,
  a11y,
}: ScreenRenderContext<VisualFractionBarProps, VisualSpecDto>) {
  const baseVisual: VisualSpecDto =
    content && content.type === "fraction_bar"
      ? content
      : { type: "fraction_bar", bars: [{ parts: 4, shaded: 1 }] };

  const firstBar = baseVisual.type === "fraction_bar" ? baseVisual.bars[0] : undefined;
  const [shadedCount, setShadedCount] = useState(firstBar?.shaded ?? 1);
  // Screen-reader mode forces interactive visuals to their static variant (§A6 / §B5).
  const isInteractive = Boolean(props.interactive) && !a11y.screenReader && Boolean(firstBar);
  const effectiveAnimate = Boolean(props.animate) && !a11y.reducedMotion;

  const displayVisual: VisualSpecDto =
    isInteractive && baseVisual.type === "fraction_bar" && baseVisual.bars.length > 0
      ? {
          type: "fraction_bar",
          bars: baseVisual.bars.map((bar, idx) =>
            idx === 0 ? { ...bar, shaded: Math.min(bar.parts, Math.max(0, shadedCount)) } : bar,
          ),
        }
      : baseVisual;

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-visual-fraction-bar"
      data-highlight={props.highlight ?? "parts"}
      data-interactive={isInteractive ? "true" : "false"}
      data-animate={effectiveAnimate ? "true" : "false"}
      className="space-y-3"
    >
      <AlternativeBanner text={props.textAlternative} screenReader={a11y.screenReader} />
      <VisualInline visual={displayVisual} compactBar={props.highlight === "compare"} />
      {isInteractive && firstBar ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShadedCount((v) => Math.max(0, v - 1))}
            className="min-h-[44px] min-w-[44px] rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 font-body text-[15px] font-bold text-ink hover:bg-primary-soft ui-focus-ring cursor-pointer"
          >
            Fewer shaded
          </button>
          <button
            type="button"
            onClick={() => setShadedCount((v) => Math.min(firstBar.parts, v + 1))}
            className="min-h-[44px] min-w-[44px] rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 font-body text-[15px] font-bold text-ink hover:bg-primary-soft ui-focus-ring cursor-pointer"
          >
            More shaded
          </button>
        </div>
      ) : null}
    </Card>
  );
}

export function VisualNumberLineScreen({
  props,
  content,
  a11y,
}: ScreenRenderContext<VisualNumberLineProps, VisualSpecDto>) {
  const visual: VisualSpecDto =
    content && content.type === "number_line"
      ? content
      : { type: "number_line", min: 0, max: 1, divisions: 4 };

  const effectiveAnimate = Boolean(props.animate) && !a11y.reducedMotion;
  const isInteractive = Boolean(props.interactive) && !a11y.screenReader;

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-visual-number-line"
      data-labels={props.labels ?? "all"}
      data-interactive={isInteractive ? "true" : "false"}
      data-animate={effectiveAnimate ? "true" : "false"}
      className="space-y-3"
    >
      <AlternativeBanner text={props.textAlternative} screenReader={a11y.screenReader} />
      <VisualInline visual={visual} />
    </Card>
  );
}

export function VisualAreaModelScreen({
  props,
  content,
  a11y,
}: ScreenRenderContext<VisualAreaModelProps, VisualSpecDto>) {
  const baseVisual: VisualSpecDto =
    content && content.type === "area_model"
      ? content
      : { type: "area_model", rows: 2, cols: 4, shadedRows: 1, shadedCols: 2 };

  const isInteractive = Boolean(props.interactive) && !a11y.screenReader;
  const initialCols = baseVisual.type === "area_model" ? baseVisual.shadedCols : 1;
  const maxCols = baseVisual.type === "area_model" ? baseVisual.cols : 4;
  const [shadedCols, setShadedCols] = useState(initialCols);

  const effectiveVisual: VisualSpecDto =
    isInteractive && baseVisual.type === "area_model"
      ? { ...baseVisual, shadedCols: Math.min(maxCols, Math.max(0, shadedCols)) }
      : baseVisual;

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-visual-area-model"
      data-interactive={isInteractive ? "true" : "false"}
      className="space-y-3"
    >
      <AlternativeBanner text={props.textAlternative} screenReader={a11y.screenReader} />
      <VisualInline visual={effectiveVisual} />
      {isInteractive ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShadedCols((c) => Math.max(0, c - 1))}
            className="min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 font-body text-[14px] font-bold text-ink hover:bg-primary-soft ui-focus-ring cursor-pointer"
          >
            Fewer columns
          </button>
          <button
            type="button"
            onClick={() => setShadedCols((c) => Math.min(maxCols, c + 1))}
            className="min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 font-body text-[14px] font-bold text-ink hover:bg-primary-soft ui-focus-ring cursor-pointer"
          >
            More columns
          </button>
        </div>
      ) : null}
    </Card>
  );
}

export function VisualTableScreen(
  ctx: ScreenRenderContext<VisualTableProps, Partial<VisualTableContent>>,
) {
  return <DynamicTable {...ctx} />;
}

export function VisualBarChartScreen(
  ctx: ScreenRenderContext<VisualBarChartProps, Partial<VisualBarChartContent>>,
) {
  return <DynamicBarChart {...ctx} />;
}

export function VisualTimelineScreen(
  ctx: ScreenRenderContext<VisualTimelineProps, Partial<VisualTimelineContent>>,
) {
  return <DynamicTimeline {...ctx} />;
}

export function VisualFlowScreen(
  ctx: ScreenRenderContext<VisualFlowProps, Partial<VisualFlowContent>>,
) {
  return <DynamicFlow {...ctx} />;
}

export function MediaImageScreen(
  ctx: ScreenRenderContext<MediaImageProps, Partial<MediaImageContent>>,
) {
  return <DynamicMediaImage {...ctx} />;
}
