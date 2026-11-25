import React from "react";

export interface FracProps {
  n: number | string;
  d: number | string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_STYLES: Record<NonNullable<FracProps["size"]>, { text: string; bar: string }> = {
  sm: { text: "text-[14px] min-w-[16px] px-1", bar: "h-[2px] my-[2px]" },
  md: { text: "text-[17px] min-w-[20px] px-1", bar: "h-[2.5px] my-[2.5px]" },
  lg: { text: "text-[22px] min-w-[26px] px-1.5", bar: "h-[3px] my-[3px]" },
};

/**
 * Stacked fraction rendered in Noto Sans 700 with tabular numerals,
 * vertically centered in running text over a rounded 2-3px bar.
 */
export function Frac({ n, d, size = "md", className = "" }: FracProps) {
  const styles = SIZE_STYLES[size];
  return (
    <span
      role="img"
      aria-label={`${n} over ${d}`}
      className={`inline-flex flex-col items-center justify-center align-middle font-body font-bold tabular-nums leading-none text-ink mx-0.5 select-none ${styles.text} ${className}`}
    >
      <span aria-hidden="true" className="leading-none">
        {n}
      </span>
      <span aria-hidden="true" className={`w-full rounded-full bg-ink block ${styles.bar}`} />
      <span aria-hidden="true" className="leading-none">
        {d}
      </span>
    </span>
  );
}
