import React from "react";

export type CardTone = "surface" | "hero" | "honey" | "feedback" | "green";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: CardTone;
  padding?: "none" | "md" | "lg";
  children?: React.ReactNode;
}

const TONE_CLASSES: Record<CardTone, string> = {
  surface: "bg-surface border border-line rounded-[var(--radius-lg)]",
  hero: "hero-card paper border border-sky-lip/70 overflow-hidden relative",
  honey: "honey-card border border-honey-lip/80 relative",
  feedback: "bg-feedback-bg border-2 border-feedback-line rounded-[var(--radius-lg)]",
  green: "bg-surface border-2 border-green-line rounded-[var(--radius-lg)]",
};

const PADDING_CLASSES: Record<NonNullable<CardProps["padding"]>, string> = {
  none: "",
  md: "p-5 sm:p-6",
  lg: "p-6 sm:p-8",
};

/**
 * Surface container adhering to docs/DESIGN.md tokens and --radius-lg geometry.
 * Hero tone uses --sky + .paper grid and --sky-lip; green tone uses --green-line.
 */
export function Card({
  tone = "surface",
  padding = "md",
  className = "",
  children,
  ...props
}: CardProps) {
  return (
    <div className={`${TONE_CLASSES[tone]} ${PADDING_CLASSES[padding]} ${className}`} {...props}>
      {children}
    </div>
  );
}
