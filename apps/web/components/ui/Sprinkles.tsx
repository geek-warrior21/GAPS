import React from "react";

export interface SprinklesProps {
  className?: string;
  animated?: boolean;
  tone?: "sky" | "honey";
}

/**
 * Decorative subtle sprinkles overlay reserved solely for the Home hero,
 * Quest card, and celebration headers. Uses docs/DESIGN.md tokens only.
 */
export function Sprinkles({ className = "", animated = false, tone = "sky" }: SprinklesProps) {
  const animClass = animated ? "sprinkle-pop" : "";
  const animStyle = (idx: number): React.CSSProperties | undefined =>
    animated ? { animationDelay: `${idx * 40}ms` } : undefined;

  if (tone === "honey") {
    return (
      <svg
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 w-full h-full select-none ${className}`}
      >
        {/* Crisp white 4-point spark */}
        <svg x="88%" y="10%" width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path
            d="M9 1 C10.4 7.2 11.8 8.6 17 9 C11.8 10.4 10.4 11.8 9 17 C7.6 11.8 6.2 10.4 1 9 C6.2 8.6 7.6 7.2 9 1 Z"
            fill="var(--surface)"
            className={animClass}
            style={animStyle(0)}
          />
        </svg>
        {/* Tangerine dot */}
        <circle
          cx="80%"
          cy="20%"
          r="3.5"
          fill="var(--tangerine)"
          className={animClass}
          style={animStyle(1)}
        />
        {/* Blue dot */}
        <circle
          cx="92%"
          cy="28%"
          r="4"
          fill="var(--sprinkle-blue)"
          className={animClass}
          style={animStyle(2)}
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full h-full select-none ${className}`}
    >
      {/* 4-point spark (--honey) top-right */}
      <svg x="89%" y="12%" width="18" height="18" viewBox="0 0 18 18" fill="none">
        <path
          d="M9 1 C10.4 7.2 11.8 8.6 17 9 C11.8 10.4 10.4 11.8 9 17 C7.6 11.8 6.2 10.4 1 9 C6.2 8.6 7.6 7.2 9 1 Z"
          fill="var(--honey)"
          className={animClass}
          style={animStyle(0)}
        />
      </svg>
      {/* 4-point spark (--primary-mid) upper-right */}
      <svg x="76%" y="18%" width="14" height="14" viewBox="0 0 18 18" fill="none">
        <path
          d="M9 1 C10.4 7.2 11.8 8.6 17 9 C11.8 10.4 10.4 11.8 9 17 C7.6 11.8 6.2 10.4 1 9 C6.2 8.6 7.6 7.2 9 1 Z"
          fill="var(--primary-mid)"
          className={animClass}
          style={animStyle(1)}
        />
      </svg>
      {/* Dot (--tangerine) right-upper */}
      <circle
        cx="84%"
        cy="34%"
        r="3.5"
        fill="var(--tangerine)"
        className={animClass}
        style={animStyle(2)}
      />
      {/* Dot (--sprinkle-blue) bottom-right */}
      <circle
        cx="93%"
        cy="82%"
        r="4.5"
        fill="var(--sprinkle-blue)"
        className={animClass}
        style={animStyle(3)}
      />
      {/* Dot (--honey) lower-right */}
      <circle
        cx="82%"
        cy="76%"
        r="3"
        fill="var(--honey)"
        className={animClass}
        style={animStyle(4)}
      />
    </svg>
  );
}
