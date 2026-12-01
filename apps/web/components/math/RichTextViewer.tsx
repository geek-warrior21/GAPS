"use client";

import React from "react";
import type { RichTextDto } from "@gaps/contracts";
import { Frac } from "@/components/ui/Frac";

interface RichTextViewerProps {
  segments: RichTextDto;
  className?: string;
  size?: "sm" | "md" | "lg";
}

export function RichTextViewer({ segments, className = "", size = "md" }: RichTextViewerProps) {
  if (!segments || !Array.isArray(segments)) {
    return null;
  }

  const textSize =
    size === "lg" ? "text-xl sm:text-2xl" : size === "sm" ? "text-sm" : "text-base sm:text-lg";

  return (
    <span
      className={`inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 font-medium ${textSize} ${className}`}
    >
      {segments.map((seg, idx) => {
        if (seg.t === "text") {
          return (
            <span key={idx} className="whitespace-pre-wrap">
              {seg.v}
            </span>
          );
        }

        if (seg.t === "frac") {
          return <Frac key={idx} n={seg.n} d={seg.d} size={size} />;
        }

        if (seg.t === "mixed") {
          return (
            <span
              key={idx}
              className="inline-flex items-center gap-0.5 align-middle mx-1 tabular-nums"
            >
              <span className="font-body font-bold text-ink leading-none">{seg.w}</span>
              <Frac n={seg.n} d={seg.d} size={size === "lg" ? "md" : "sm"} />
            </span>
          );
        }

        if (seg.t === "math") {
          return (
            <span
              key={idx}
              className="font-body tabular-nums font-semibold text-primary-deep px-1 rounded-[var(--radius-xs)] bg-surface border border-line"
            >
              {seg.v}
            </span>
          );
        }

        if (seg.t === "blank") {
          return (
            <span
              key={idx}
              className="inline-block w-12 h-6 border-b-2 border-primary border-dashed bg-surface/50 rounded-[var(--radius-xs)] mx-1"
              role="img"
              aria-label="blank space"
            />
          );
        }

        return null;
      })}
    </span>
  );
}
