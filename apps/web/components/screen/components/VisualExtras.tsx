"use client";

import React from "react";
import type {
  MediaImageContent,
  MediaImageProps,
  VisualBarChartContent,
  VisualBarChartProps,
  VisualFlowContent,
  VisualFlowProps,
  VisualTableContent,
  VisualTableProps,
  VisualTimelineContent,
  VisualTimelineProps,
} from "@gaps/registry";
import { Card } from "@/components/ui/Card";
import type { ScreenRenderContext } from "../types";

function renderTextAlternativeNote(
  textAlternative: string | undefined,
  screenReader: boolean,
): React.ReactNode {
  if (!textAlternative) return null;
  if (screenReader) {
    return (
      <p className="font-body text-[14px] font-semibold text-text bg-surface-2 border border-line rounded-[var(--radius-sm)] px-3 py-2">
        {textAlternative}
      </p>
    );
  }
  return <p className="sr-only">{textAlternative}</p>;
}

export function VisualTableInner({
  props,
  content,
  a11y,
}: ScreenRenderContext<VisualTableProps, Partial<VisualTableContent>>) {
  const columns = content?.columns ?? [];
  const rows = content?.rows ?? [];

  return (
    <Card tone="surface" padding="md" data-testid="screen-visual-table" className="space-y-3">
      {content?.caption ? (
        <h3 className="font-display font-bold text-[18px] text-ink">{content.caption}</h3>
      ) : null}
      {renderTextAlternativeNote(props.textAlternative, a11y.screenReader)}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left font-body text-[14px]">
          <thead>
            <tr className="border-b-2 border-line text-muted">
              {columns.map((col, idx) => (
                <th key={idx} scope="col" className="py-2 pr-4 font-bold">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row, rIdx) => {
              const highlighted = props.highlight === rIdx;
              return (
                <tr
                  key={rIdx}
                  className={highlighted ? "bg-primary-soft font-bold text-ink" : "text-text"}
                >
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="py-2 pr-4 tabular-nums">
                      {cell}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function VisualBarChartInner({
  props,
  content,
  a11y,
}: ScreenRenderContext<VisualBarChartProps, Partial<VisualBarChartContent>>) {
  const bars = content?.bars ?? [];
  const maxVal = Math.max(1, ...bars.map((b) => Math.abs(b.value)));
  const unit = content?.unit ? ` ${content.unit}` : "";

  return (
    <Card tone="surface" padding="md" data-testid="screen-visual-bar-chart" className="space-y-3">
      {content?.title ? (
        <h3 className="font-display font-bold text-[18px] text-ink">{content.title}</h3>
      ) : null}
      {renderTextAlternativeNote(props.textAlternative, a11y.screenReader)}
      <div className="space-y-2.5" role="list" aria-label={content?.title ?? "Bar chart"}>
        {bars.map((bar, idx) => {
          const pct = Math.max(4, Math.min(100, Math.round((Math.abs(bar.value) / maxVal) * 100)));
          const highlighted = props.highlight === idx;
          return (
            <div key={`${bar.label}-${idx}`} role="listitem" className="space-y-1">
              <div className="flex items-center justify-between text-[14px] font-body">
                <span
                  className={highlighted ? "font-bold text-primary-deep" : "font-semibold text-ink"}
                >
                  {bar.label}
                </span>
                <span className="font-bold text-ink tabular-nums">
                  {bar.value}
                  {unit}
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-surface-2 overflow-hidden border border-line">
                <div
                  className={`h-full rounded-full ${highlighted ? "bg-orange" : "bg-primary"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function VisualTimelineInner({
  props,
  content,
  a11y,
}: ScreenRenderContext<VisualTimelineProps, Partial<VisualTimelineContent>>) {
  const events = content?.events ?? [];

  return (
    <Card tone="surface" padding="md" data-testid="screen-visual-timeline" className="space-y-3">
      {content?.title ? (
        <h3 className="font-display font-bold text-[18px] text-ink">{content.title}</h3>
      ) : null}
      {renderTextAlternativeNote(props.textAlternative, a11y.screenReader)}
      <ol className="space-y-2.5 border-l-2 border-primary-tint pl-4 ml-2">
        {events.map((ev, idx) => {
          const highlighted = props.highlight === idx;
          return (
            <li
              key={`${ev.label}-${idx}`}
              className={`rounded-[var(--radius-sm)] border px-3 py-2 ${
                highlighted ? "border-primary bg-primary-soft" : "border-line bg-surface-2"
              }`}
            >
              <p className="font-body text-[14px] font-bold text-ink">{ev.label}</p>
              <p className="font-body text-[14px] text-text">{ev.detail}</p>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

export function VisualFlowInner({
  props,
  content,
  a11y,
}: ScreenRenderContext<VisualFlowProps, Partial<VisualFlowContent>>) {
  const nodes = content?.nodes ?? [];
  const edges = content?.edges ?? [];
  const edgeMap = new Map<string, string | undefined>();
  for (const e of edges) {
    edgeMap.set(e.from, e.label);
  }

  return (
    <Card tone="surface" padding="md" data-testid="screen-visual-flow" className="space-y-3">
      {content?.title ? (
        <h3 className="font-display font-bold text-[18px] text-ink">{content.title}</h3>
      ) : null}
      {renderTextAlternativeNote(props.textAlternative, a11y.screenReader)}
      <ol className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
        {nodes.map((node, idx) => {
          const highlighted = props.highlight === idx;
          const edgeLabel = edgeMap.get(node.id);
          const hasNext = idx < nodes.length - 1;
          return (
            <React.Fragment key={node.id}>
              <li
                className={`rounded-[var(--radius-md)] border px-3.5 py-2.5 font-body text-[14px] font-bold ${
                  highlighted
                    ? "border-primary bg-primary-soft text-primary-deep"
                    : "border-line bg-surface-2 text-ink"
                }`}
              >
                {node.label}
              </li>
              {hasNext ? (
                <li
                  aria-hidden="true"
                  className="font-body text-[12px] font-semibold text-muted px-1"
                >
                  {edgeLabel ? `then (${edgeLabel})` : "next"}
                </li>
              ) : null}
            </React.Fragment>
          );
        })}
      </ol>
    </Card>
  );
}

export function MediaImageInner({
  props,
  content,
}: ScreenRenderContext<MediaImageProps, Partial<MediaImageContent>>) {
  const alt = props.altText ?? content?.altText ?? "Curated study illustration";
  const variant = content?.variant ?? "balance";

  return (
    <Card tone="surface" padding="md" data-testid="screen-media-image" className="space-y-2.5">
      <div className="rounded-[var(--radius-md)] bg-surface-2 border border-line p-4 flex items-center justify-center">
        <svg
          width="160"
          height="72"
          viewBox="0 0 160 72"
          role="img"
          aria-label={alt}
          className="text-primary"
        >
          {variant === "layers" ? (
            <>
              <rect
                x="20"
                y="10"
                width="120"
                height="14"
                rx="4"
                fill="currentColor"
                fillOpacity="0.2"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <rect
                x="20"
                y="29"
                width="120"
                height="14"
                rx="4"
                fill="currentColor"
                fillOpacity="0.35"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <rect
                x="20"
                y="48"
                width="120"
                height="14"
                rx="4"
                fill="currentColor"
                fillOpacity="0.5"
                stroke="currentColor"
                strokeWidth="1.8"
              />
            </>
          ) : (
            <>
              <line
                x1="80"
                y1="14"
                x2="80"
                y2="58"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <line
                x1="36"
                y1="24"
                x2="124"
                y2="24"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <rect
                x="24"
                y="34"
                width="24"
                height="14"
                rx="3"
                fill="currentColor"
                fillOpacity="0.25"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <rect
                x="112"
                y="34"
                width="24"
                height="14"
                rx="3"
                fill="currentColor"
                fillOpacity="0.25"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <line
                x1="60"
                y1="58"
                x2="100"
                y2="58"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </>
          )}
        </svg>
      </div>
      {content?.caption ? (
        <p className="font-body text-[13px] font-semibold text-muted">{content.caption}</p>
      ) : null}
    </Card>
  );
}
