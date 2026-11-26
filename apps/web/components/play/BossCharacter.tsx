import React from "react";

export type BossCharacterKind = "splitter" | "multiplier" | "riddle" | "generic";

export interface BossCharacterProps {
  /** Selects character motif dynamically by chapter or custom art prop. */
  character?: BossCharacterKind | string;
  size?: number;
  locked?: boolean;
  defeated?: boolean;
  className?: string;
}

export function resolveBossCharacterKind(chapterOrArt?: string | null): BossCharacterKind {
  switch ((chapterOrArt ?? "").toUpperCase()) {
    case "A":
    case "SPLITTER":
      return "splitter";
    case "B":
    case "MULTIPLIER":
      return "multiplier";
    case "C":
    case "RIDDLE":
      return "riddle";
    default:
      return "generic";
  }
}

function SmallHoneyCrown() {
  return (
    <path
      d="M23 11L25.5 4.5L31 8.5L36.5 4.5L39 11Z"
      fill="var(--honey)"
      stroke="var(--honey-ink)"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  );
}

/**
 * Decorative geometric character art for chapter bosses. Uses docs/DESIGN.md tokens
 * only (--tangerine, --sky-lip, --primary-mid, --boss-blob, --grey-dot, --honey, --ink).
 */
export function BossCharacter({
  character = "A",
  size = 62,
  locked = false,
  defeated = false,
  className = "",
}: BossCharacterProps) {
  const kind = resolveBossCharacterKind(character);

  const eyeFill = locked ? "var(--grey-dot)" : "var(--ink)";
  const featureStroke = locked ? "var(--grey-dot)" : "var(--tangerine)";

  if (kind === "splitter") {
    const bodyFill = locked ? "var(--empty)" : "var(--tangerine-soft)";
    const hornFill = locked ? "var(--grey-dot)" : "var(--tangerine)";
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 62 62"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        {defeated ? <SmallHoneyCrown /> : null}
        {/* Two small horns */}
        <path d="M18 16L14 7L24 13Z" fill={hornFill} />
        <path d="M44 16L48 7L38 13Z" fill={hornFill} />
        {/* 24px radius circle split into quarters */}
        <circle cx="31" cy="34" r="24" fill={bodyFill} stroke={hornFill} strokeWidth="2" />
        <line x1="31" y1="10" x2="31" y2="58" stroke={featureStroke} strokeWidth="2" />
        <line x1="7" y1="34" x2="55" y2="34" stroke={featureStroke} strokeWidth="2" />
        {/* Eyes and smile */}
        <circle cx="23" cy="27" r="2.5" fill={eyeFill} />
        <circle cx="39" cy="27" r="2.5" fill={eyeFill} />
        <path
          d="M24 41C26.2 44.2 35.8 44.2 38 41"
          stroke={eyeFill}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (kind === "multiplier") {
    const bodyFill = locked ? "var(--empty)" : "var(--sky-lip)";
    const antennaStroke = locked ? "var(--grey-dot)" : "var(--primary-mid)";
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 62 62"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        {defeated ? <SmallHoneyCrown /> : null}
        {/* Two antennae */}
        <line
          x1="22"
          y1="15"
          x2="18"
          y2="7"
          stroke={antennaStroke}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="18" cy="7" r="2.5" fill={antennaStroke} />
        <line
          x1="40"
          y1="15"
          x2="44"
          y2="7"
          stroke={antennaStroke}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="44" cy="7" r="2.5" fill={antennaStroke} />
        {/* 18px-radius rounded square */}
        <rect
          x="8"
          y="14"
          width="46"
          height="44"
          rx="18"
          fill={bodyFill}
          stroke={antennaStroke}
          strokeWidth="2"
        />
        {/* Eyes, tangerine cheeks, x-mouth */}
        <circle cx="23" cy="31" r="2.5" fill={eyeFill} />
        <circle cx="39" cy="31" r="2.5" fill={eyeFill} />
        {!locked ? (
          <>
            <circle cx="17" cy="39" r="3.2" fill="var(--tangerine-soft)" />
            <circle cx="45" cy="39" r="3.2" fill="var(--tangerine-soft)" />
          </>
        ) : null}
        <path
          d="M27.5 39.5L34.5 46.5M34.5 39.5L27.5 46.5"
          stroke={eyeFill}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (kind === "riddle") {
    const bodyFill = locked ? "var(--empty)" : "var(--boss-blob)";
    const borderStroke = locked ? "var(--grey-dot)" : "var(--muted)";
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 62 62"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        {defeated ? <SmallHoneyCrown /> : null}
        {/* Soft cloud/blob */}
        <path
          d="M15 49C10 47 8 39 11 33C9 25 15 16 24 15C29 10 39 11 44 17C52 19 56 29 51 37C53 45 46 53 38 52C30 56 20 54 15 49Z"
          fill={bodyFill}
          stroke={borderStroke}
          strokeWidth="2"
        />
        {/* Question-mark curl */}
        <path
          d="M26 27.5C26 23.8 28.8 21.5 32 21.5C35.2 21.5 37.5 23.8 37.5 26.8C37.5 29.8 33.8 30.8 32 33.2V36"
          stroke={eyeFill}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle cx="32" cy="42" r="2.1" fill={eyeFill} />
      </svg>
    );
  }

  // Generic future chapter character fallback
  const bodyFill = locked ? "var(--empty)" : "var(--primary-soft)";
  const accentStroke = locked ? "var(--grey-dot)" : "var(--primary-mid)";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 62 62"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {defeated ? <SmallHoneyCrown /> : null}
      <circle cx="31" cy="34" r="22" fill={bodyFill} stroke={accentStroke} strokeWidth="2" />
      <circle cx="24" cy="31" r="2.4" fill={eyeFill} />
      <circle cx="38" cy="31" r="2.4" fill={eyeFill} />
      <path d="M25 40H37" stroke={eyeFill} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
