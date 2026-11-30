"use client";

import React from "react";
import type { IconId } from "@gaps/content";

export interface WorldIconProps {
  icon: string;
  size?: number;
  className?: string;
}

const ICON_PATHS: Record<IconId, React.ReactNode> = {
  atom: (
    <>
      <circle cx="12" cy="12" r="2" />
      <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(35 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-35 12 12)" />
    </>
  ),
  leaf: (
    <>
      <path d="M5 19C5 10 11 5 20 5c0 9-5 14-15 14Z" />
      <path d="M5 19c3-4 7-7 11-9" />
    </>
  ),
  planet: (
    <>
      <circle cx="12" cy="12" r="6" />
      <ellipse cx="12" cy="12" rx="10" ry="3.2" transform="rotate(-22 12 12)" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3.5 9h17M3.5 15h17" />
    </>
  ),
  book: (
    <>
      <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
      <path d="M5 17a3 3 0 0 1 3-3h11" />
    </>
  ),
  "music-note": (
    <>
      <path d="M9 17V6l10-2v11" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18 2 2 0 0 0 2-2v-.5a1.5 1.5 0 0 1 1.5-1.5H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3Z" />
      <circle cx="8" cy="10" r="1" />
      <circle cx="12" cy="7.5" r="1" />
      <circle cx="16" cy="10" r="1" />
    </>
  ),
  ball: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18M3.5 9.5c5 2 12 2 17 0M3.5 14.5c5-2 12-2 17 0" />
    </>
  ),
  code: (
    <>
      <path d="m8 8-4 4 4 4" />
      <path d="m16 8 4 4-4 4" />
      <path d="m13.5 5-3 14" />
    </>
  ),
  coin: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v10M9.5 10.5c0-1.1 1.1-2 2.5-2s2.5.9 2.5 2-1.1 1.7-2.5 1.7-2.5.7-2.5 1.8 1.1 2 2.5 2 2.5-.9 2.5-2" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" />
    </>
  ),
  flask: (
    <>
      <path d="M9 3h6M10 3v5l-5.5 9A2 2 0 0 0 6.2 20h11.6a2 2 0 0 0 1.7-3L14 8V3" />
      <path d="M7.5 15h9" />
    </>
  ),
  calculator: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <rect x="8" y="6" width="8" height="3.5" rx="0.5" />
      <path d="M8.5 13h1M12 13h1M15.5 13h.5M8.5 16.5h1M12 16.5h1M15.5 16.5h.5" />
    </>
  ),
  fractions: (
    <>
      <rect x="4" y="5" width="16" height="5" rx="1" />
      <path d="M9.5 5v5M14.5 5v5" />
      <rect x="4" y="14" width="16" height="5" rx="1" />
      <path d="M12 14v5" />
    </>
  ),
  bolt: <polygon points="13 2 4 14 11 14 10 22 20 10 13 10 13 2" />,
  flame: (
    <path d="M12 3c2 3 5.5 5.3 5.5 9.5a5.5 5.5 0 1 1-11 0c0-2.8 1.6-5.2 3.3-6.8.4 1.6 1.2 2.4 2.2 2.8-.4-2.1 0-4.2 0-5.5Z" />
  ),
  "water-drop": <path d="M12 3.5S6 10.5 6 15a6 6 0 0 0 12 0c0-4.5-6-11.5-6-11.5Z" />,
  microscope: (
    <>
      <path d="M6 19h12M9 19v-3h6v3M14 5l-3 7 3 1 3-7-3-1Z" />
      <path d="M16 11a5 5 0 0 1-5 5" />
    </>
  ),
  telescope: (
    <>
      <path d="m4 14 14-7 2 4-14 7-2-4Z" />
      <path d="M11 14v6M8 20l3-5 3 5" />
    </>
  ),
  mountain: (
    <>
      <path d="m3 19 6.5-11 4 6.5 2.5-3.5 5 8Z" />
      <path d="m7.5 11.5 2 1.2 2-1.2" />
    </>
  ),
  landmark: (
    <>
      <path d="M4 20h16M5 10h14M6 10v7M10 10v7M14 10v7M18 10v7M3 10l9-6 9 6" />
    </>
  ),
  scroll: (
    <>
      <path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
      <path d="M8 9h7M8 13h7M8 16.5h4" />
    </>
  ),
  feather: (
    <>
      <path d="M19 5c-5 0-9.5 3.5-11 9l-3 5 5-3c5.5-1.5 9-6 9-11Z" />
      <path d="m6 18 7-7" />
    </>
  ),
  language: (
    <>
      <path d="M4 6h8M8 4v2c0 4.5-2.5 7.5-4 9" />
      <path d="M6.5 10.5c1.3 1.5 3 2.8 4.5 3.5" />
      <path d="m13 19 4-10 4 10M14.2 16h5.6" />
    </>
  ),
  briefcase: (
    <>
      <rect x="4" y="7" width="16" height="12" rx="2" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 12h16" />
    </>
  ),
  puzzle: (
    <path d="M7 4h4v2a2 2 0 1 0 4 0V4h3v5h-2a2 2 0 1 0 0 4h2v5h-5v-2a2 2 0 1 0-4 0v2H4v-5h2a2 2 0 1 0 0-4H4V4h3Z" />
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
      <circle cx="12" cy="12" r="6.2" />
    </>
  ),
  wrench: (
    <path d="M14.7 6.3a4.5 4.5 0 0 0-5.9 5.9L4.5 16.5a1.5 1.5 0 0 0 2.1 2.1l4.3-4.3a4.5 4.5 0 0 0 5.9-5.9l-2.3 2.3-2.1-2.1 2.3-2.3Z" />
  ),
  camera: (
    <>
      <path d="M4 8h3l2-2h6l2 2h3v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V8Z" />
      <circle cx="12" cy="13" r="3" />
    </>
  ),
  film: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M8 5v14M16 5v14M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4" />
    </>
  ),
  headphones: (
    <>
      <path d="M4 14a8 8 0 0 1 16 0" />
      <rect x="4" y="13" width="3.5" height="6" rx="1.5" />
      <rect x="16.5" y="13" width="3.5" height="6" rx="1.5" />
    </>
  ),
  seedling: (
    <>
      <path d="M12 20v-8" />
      <path d="M12 12c0-4 3-6 7-6 0 4-3 6-7 6Z" />
      <path d="M12 14c0-3.5-2.8-5.5-6.5-5.5 0 3.5 2.8 5.5 6.5 5.5Z" />
    </>
  ),
  paw: (
    <>
      <circle cx="6.5" cy="9" r="1.6" />
      <circle cx="10.2" cy="6.5" r="1.6" />
      <circle cx="14" cy="6.5" r="1.6" />
      <circle cx="17.5" cy="9" r="1.6" />
      <path d="M8 16.5c0-2.4 1.8-4 4-4s4 1.6 4 4c0 1.4-1.2 2.2-2.4 1.9l-1.6-.4-1.6.4C9.2 18.7 8 17.9 8 16.5Z" />
    </>
  ),
  bird: (
    <>
      <path d="M4 15c2-5 6-8 11-7l4-1-2 3c0 4.5-3.5 8-8 8-2.3 0-4-1.2-5-3Z" />
      <path d="M9 18v2M12 18v2" />
    </>
  ),
  dna: (
    <>
      <path d="M7 4c0 4 10 4 10 8s-10 4-10 8" />
      <path d="M17 4c0 4-10 4-10 8s10 4 10 8" />
      <path d="M8.5 7.5h7M8.5 16.5h7" />
    </>
  ),
  magnet: <path d="M6 5v7a6 6 0 0 0 12 0V5h-3.5v7a2.5 2.5 0 0 1-5 0V5H6Z" />,
  prism: (
    <>
      <polygon points="12 4 4 18 20 18" />
      <path d="M3 11h6M15.5 11l5.5 2.5" />
    </>
  ),
  ruler: (
    <>
      <path d="m16 4 4 4L8 20l-4-4L16 4Z" />
      <path d="m13 7 1.8 1.8M10.5 9.5l1.8 1.8M8 12l1.8 1.8" />
    </>
  ),
  shapes: (
    <>
      <circle cx="8" cy="15.5" r="4" />
      <polygon points="13.5 4 9 11.5 18 11.5" />
      <rect x="14" y="13.5" width="6" height="6" rx="1" />
    </>
  ),
  "star-spark": <path d="m12 3 2.2 6.3L20.5 11l-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-1.7L12 3Z" />,
};

/** Renders the vector icon for a category, course, or world from ICON_SET. */
export function WorldIcon({ icon, size = 22, className = "" }: WorldIconProps) {
  const pathNode = ICON_PATHS[icon as IconId] ?? ICON_PATHS["star-spark"];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {pathNode}
    </svg>
  );
}
