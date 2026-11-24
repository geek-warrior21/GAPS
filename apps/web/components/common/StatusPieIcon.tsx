import React from "react";

export type StatusType =
  "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";

export interface StatusConfig {
  label: string;
  engineStatus: StatusType;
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

export interface StatusPieIconProps {
  status: StatusType;
  size?: number;
  className?: string;
  "aria-hidden"?: boolean;
}

export function StatusPieIcon({
  status,
  size = 20,
  className = "",
  "aria-hidden": ariaHidden = true,
}: StatusPieIconProps) {
  switch (status) {
    case "not_assessed":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          className={`shrink-0 ${className}`}
          aria-hidden={ariaHidden}
        >
          <circle
            cx="10"
            cy="10"
            r="8.5"
            stroke="var(--status-not-assessed)"
            strokeWidth="1.6"
            strokeDasharray="3 2.5"
          />
        </svg>
      );
    case "needs_support":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          className={`shrink-0 ${className}`}
          aria-hidden={ariaHidden}
        >
          <circle cx="10" cy="10" r="8.5" fill="white" stroke="var(--peach)" strokeWidth="1.6" />
          <path d="M 10 10 L 10 1.5 A 8.5 8.5 0 0 1 18.5 10 Z" fill="var(--peach)" />
        </svg>
      );
    case "developing":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          className={`shrink-0 ${className}`}
          aria-hidden={ariaHidden}
        >
          <circle
            cx="10"
            cy="10"
            r="8.5"
            fill="white"
            stroke="var(--status-developing-stroke)"
            strokeWidth="1.6"
          />
          <path
            d="M 10 10 L 10 1.5 A 8.5 8.5 0 0 1 10 18.5 Z"
            fill="var(--status-developing-fill)"
          />
        </svg>
      );
    case "demonstrated":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          className={`shrink-0 ${className}`}
          aria-hidden={ariaHidden}
        >
          <circle cx="10" cy="10" r="9" fill="var(--primary)" />
        </svg>
      );
    case "retained":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          className={`shrink-0 ${className}`}
          aria-hidden={ariaHidden}
        >
          <circle cx="10" cy="10" r="9" fill="var(--mint)" />
          <polygon
            points="10,4.2 11.6,7.8 15.5,8.2 12.6,10.8 13.4,14.6 10,12.7 6.6,14.6 7.4,10.8 4.5,8.2 8.4,7.8"
            fill="white"
          />
        </svg>
      );
    default:
      return null;
  }
}
