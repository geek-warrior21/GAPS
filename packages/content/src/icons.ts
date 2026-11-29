/**
 * Fixed catalog of SVG icon ids used across categories, courses, and worlds.
 * Visual SVGs in apps/web must provide one icon per entry in ICON_SET.
 */
export const ICON_SET = [
  "atom",
  "leaf",
  "planet",
  "globe",
  "book",
  "music-note",
  "palette",
  "ball",
  "code",
  "coin",
  "compass",
  "flask",
  "calculator",
  "fractions",
  "bolt",
  "flame",
  "water-drop",
  "microscope",
  "telescope",
  "mountain",
  "landmark",
  "scroll",
  "feather",
  "language",
  "briefcase",
  "puzzle",
  "gear",
  "wrench",
  "camera",
  "film",
  "headphones",
  "seedling",
  "paw",
  "bird",
  "dna",
  "magnet",
  "prism",
  "ruler",
  "shapes",
  "star-spark",
] as const;

export type IconId = (typeof ICON_SET)[number];

export const ICON_ID_SET: ReadonlySet<string> = new Set<string>(ICON_SET);

export function isValidIconId(value: string): value is IconId {
  return ICON_ID_SET.has(value);
}
