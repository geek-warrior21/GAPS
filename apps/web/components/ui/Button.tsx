"use client";

import React from "react";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "text";
export type ButtonSize = "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leadingIcon?: React.ReactNode;
  children?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-primary text-surface ui-btn-primary",
  secondary: "bg-surface border-2 border-primary text-primary hover:bg-primary-soft ui-focus-ring",
  quiet:
    "bg-surface border-2 border-line text-primary-deep hover:bg-surface-2 hover:border-primary-tint ui-focus-ring",
  text: "bg-transparent text-primary hover:bg-primary-soft/60 ui-focus-ring min-h-[44px]",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: "min-h-[48px] px-5 py-2.5 text-[17px] leading-none",
  lg: "min-h-[56px] px-7 py-3 text-[19px] leading-none",
};

/**
 * Primary interactive button following docs/DESIGN.md tokens and tight --radius-md corners.
 * Noto Sans 700 display weight, optional leading icon, zero trailing arrows.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    leadingIcon,
    type = "button",
    className = "",
    children,
    ...props
  },
  ref,
) {
  const sizeClass =
    variant === "text"
      ? size === "lg"
        ? "min-h-[48px] px-4 py-2 text-[18px] leading-none"
        : "min-h-[44px] px-3 py-2 text-[17px] leading-none"
      : SIZE_CLASSES[size];

  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] font-body font-bold transition-[transform,background-color,border-color,color,box-shadow] duration-100 select-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none ${VARIANT_CLASSES[variant]} ${sizeClass} ${className}`}
      {...props}
    >
      {leadingIcon ? (
        <span className="inline-flex items-center justify-center shrink-0" aria-hidden="true">
          {leadingIcon}
        </span>
      ) : null}
      <span>{children}</span>
    </button>
  );
});
