"use client";

import React from "react";
import Link from "next/link";

export interface NewWorldCardProps {
  href?: string;
  className?: string;
}

/** Dashed action card placed last in Home's My worlds grid to open /worlds/new. */
export function NewWorldCard({ href = "/worlds/new", className = "" }: NewWorldCardProps) {
  return (
    <Link
      href={href}
      prefetch={false}
      data-testid="new-world-card"
      className={`min-h-[140px] rounded-[var(--radius-lg)] border-2 border-dashed border-primary-light bg-surface-2 hover:bg-primary-soft/60 p-4 flex flex-col items-center justify-center text-center gap-2.5 transition-colors ui-focus-ring ${className}`}
    >
      <span
        aria-hidden="true"
        className="w-11 h-11 rounded-[var(--radius-md)] bg-sky border border-sky-lip text-primary inline-flex items-center justify-center font-display font-bold text-[24px] leading-none"
      >
        +
      </span>
      <span className="font-display font-bold text-[18px] text-ink">+ New world</span>
      <span className="font-body text-[13px] text-muted">
        Browse school topics or explore something new
      </span>
    </Link>
  );
}
