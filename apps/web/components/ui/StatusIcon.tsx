import React from "react";

export type StatusType =
  "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";

export interface StatusConfig {
  engineStatus: StatusType;
  label: string;
}

export const STATUS_CONFIG: Record<StatusType, StatusConfig> = {
  not_assessed: {
    engineStatus: "not_assessed",
    label: "Not explored yet",
  },
  needs_support: {
    engineStatus: "needs_support",
    label: "Let's work on this",
  },
  developing: {
    engineStatus: "developing",
    label: "Getting there",
  },
  demonstrated: {
    engineStatus: "demonstrated",
    label: "You can do this",
  },
  retained: {
    engineStatus: "retained",
    label: "Locked in",
  },
};

export const STATUS_LABELS: Record<StatusType, string> = {
  not_assessed: STATUS_CONFIG.not_assessed.label,
  needs_support: STATUS_CONFIG.needs_support.label,
  developing: STATUS_CONFIG.developing.label,
  demonstrated: STATUS_CONFIG.demonstrated.label,
  retained: STATUS_CONFIG.retained.label,
};

export interface StatusIconProps {
  status: StatusType;
  size?: number;
  className?: string;
  /** True when adjacent text renders the status label; false provides standalone img semantics. */
  "aria-hidden"?: boolean;
}

/**
 * Fraction-pie status SVG indicator from docs/DESIGN.md.
 * Uses viewBox 0 0 18 18 with r=7.5 for outlined rings and r=8.2 for solid circles.
 */
export function StatusIcon({
  status,
  size = 18,
  className = "",
  "aria-hidden": ariaHidden = false,
}: StatusIconProps) {
  const label = STATUS_LABELS[status] ?? STATUS_LABELS.not_assessed;
  const a11yProps = ariaHidden
    ? { "aria-hidden": true as const }
    : { role: "img" as const, "aria-label": label };

  switch (status) {
    case "not_assessed":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 18 18"
          fill="none"
          className={`shrink-0 ${className}`}
          {...a11yProps}
        >
          <circle
            cx="9"
            cy="9"
            r="7.5"
            stroke="var(--grey-dot)"
            strokeWidth="1.6"
            strokeDasharray="2.8 2.4"
          />
        </svg>
      );
    case "needs_support":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 18 18"
          fill="none"
          className={`shrink-0 ${className}`}
          {...a11yProps}
        >
          <circle
            cx="9"
            cy="9"
            r="7.5"
            fill="var(--surface)"
            stroke="var(--orange)"
            strokeWidth="1.6"
          />
          <path d="M 9 9 L 9 1.5 A 7.5 7.5 0 0 1 16.5 9 Z" fill="var(--orange)" />
        </svg>
      );
    case "developing":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 18 18"
          fill="none"
          className={`shrink-0 ${className}`}
          {...a11yProps}
        >
          <circle
            cx="9"
            cy="9"
            r="7.5"
            fill="var(--surface)"
            stroke="var(--primary-mid)"
            strokeWidth="1.6"
          />
          <path d="M 9 9 L 9 1.5 A 7.5 7.5 0 0 1 9 16.5 Z" fill="var(--primary-light)" />
        </svg>
      );
    case "demonstrated":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 18 18"
          fill="none"
          className={`shrink-0 ${className}`}
          {...a11yProps}
        >
          <circle cx="9" cy="9" r="8.2" fill="var(--primary)" />
        </svg>
      );
    case "retained":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 18 18"
          fill="none"
          className={`shrink-0 ${className}`}
          {...a11yProps}
        >
          <circle cx="9" cy="9" r="8.2" fill="var(--green)" />
          <polygon
            points="9,3.9 10.4,7.0 13.8,7.4 11.2,9.7 11.9,13.1 9,11.4 6.1,13.1 6.8,9.7 4.2,7.4 7.6,7.0"
            fill="var(--surface)"
          />
        </svg>
      );
  }
}

export interface StatusChipProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: StatusType;
  size?: number;
  /** Optional custom visible label (e.g. prerequisite skill name on GapMap "Builds on"). */
  label?: string;
}

/**
 * Chip pairing StatusIcon (decorative) with its standardized student-facing label
 * or a contextual skill label. Uses tight --radius-xs (6px) chip corners and white background.
 */
export function StatusChip({
  status,
  size = 18,
  label: labelOverride,
  className = "",
  ...props
}: StatusChipProps) {
  const statusLabel = STATUS_LABELS[status] ?? STATUS_LABELS.not_assessed;
  const visibleLabel = labelOverride ?? statusLabel;
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-[var(--radius-xs)] bg-surface border border-line px-2.5 py-1.5 font-body text-[14px] font-semibold leading-none text-ink ${className}`}
      aria-label={labelOverride ? `${labelOverride}: ${statusLabel}` : undefined}
      {...props}
    >
      <StatusIcon status={status} size={size} aria-hidden />
      <span>{visibleLabel}</span>
    </span>
  );
}
