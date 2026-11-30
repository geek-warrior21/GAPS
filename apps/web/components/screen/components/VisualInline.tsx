"use client";

import dynamic from "next/dynamic";
import type { VisualSpecDto } from "@gaps/contracts";

const DynamicVisualViewer = dynamic(
  () => import("@/components/visuals/VisualViewer").then((mod) => mod.VisualViewer),
  {
    ssr: true,
    loading: () => (
      <div
        data-testid="screen-visual-loading"
        className="min-h-[64px] rounded-[var(--radius-md)] bg-surface-2 border border-line"
        aria-hidden="true"
      />
    ),
  },
);

export interface VisualInlineProps {
  readonly visual: VisualSpecDto;
  readonly className?: string;
  readonly compactBar?: boolean;
}

/**
 * Code-split wrapper around VisualViewer so non-visual routes keep initial JS
 * small while still server-rendering visual markup in Next builds (§B5).
 */
export function VisualInline({ visual, className = "", compactBar = false }: VisualInlineProps) {
  return <DynamicVisualViewer visual={visual} className={className} compactBar={compactBar} />;
}
