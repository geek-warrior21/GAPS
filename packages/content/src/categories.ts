import type { ExploreCategory } from "./explore-policy";
import type { IconId } from "./icons";

export type CategoryGroup = "school" | "explore";

export interface CategoryDefinition {
  readonly id: string;
  readonly group: CategoryGroup;
  readonly title: string;
  readonly icon: IconId;
  /** Design-token name matching CSS custom properties in globals.css (no hex values). */
  readonly colour: string;
  readonly ord: number;
}

export const CATEGORIES: readonly CategoryDefinition[] = [
  // School categories (Class subjects)
  {
    id: "school-maths",
    group: "school",
    title: "Maths",
    icon: "calculator",
    colour: "primary",
    ord: 1,
  },
  {
    id: "school-science",
    group: "school",
    title: "Science",
    icon: "flask",
    colour: "green",
    ord: 2,
  },
  {
    id: "school-english",
    group: "school",
    title: "English",
    icon: "book",
    colour: "primary-mid",
    ord: 3,
  },
  {
    id: "school-social-science",
    group: "school",
    title: "Social Science",
    icon: "landmark",
    colour: "honey",
    ord: 4,
  },
  {
    id: "school-hindi",
    group: "school",
    title: "Hindi",
    icon: "feather",
    colour: "orange",
    ord: 5,
  },
  {
    id: "school-computers",
    group: "school",
    title: "Computers",
    icon: "code",
    colour: "primary",
    ord: 6,
  },

  // Explore categories (matching §A13 / explore-policy.ts allowed classes)
  {
    id: "space",
    group: "explore",
    title: "Space & astronomy",
    icon: "planet",
    colour: "primary",
    ord: 7,
  },
  {
    id: "nature-animals",
    group: "explore",
    title: "Nature & animals",
    icon: "leaf",
    colour: "green",
    ord: 8,
  },
  {
    id: "how-things-work",
    group: "explore",
    title: "How things work",
    icon: "gear",
    colour: "orange",
    ord: 9,
  },
  {
    id: "coding-tech",
    group: "explore",
    title: "Coding & tech",
    icon: "code",
    colour: "primary-mid",
    ord: 10,
  },
  {
    id: "arts-music-crafts",
    group: "explore",
    title: "Arts, music & crafts",
    icon: "palette",
    colour: "tangerine",
    ord: 11,
  },
  {
    id: "sports",
    group: "explore",
    title: "Sports",
    icon: "ball",
    colour: "green",
    ord: 12,
  },
  {
    id: "languages",
    group: "explore",
    title: "Languages",
    icon: "language",
    colour: "honey",
    ord: 13,
  },
  {
    id: "money-basics",
    group: "explore",
    title: "Money basics",
    icon: "coin",
    colour: "honey",
    ord: 14,
  },
  {
    id: "places-cultures",
    group: "explore",
    title: "Places & cultures",
    icon: "globe",
    colour: "primary",
    ord: 15,
  },
  {
    id: "careers",
    group: "explore",
    title: "Careers",
    icon: "compass",
    colour: "orange",
    ord: 16,
  },
] as const;

export const CATEGORIES_BY_ID: Readonly<Record<string, CategoryDefinition>> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
);

export const EXPLORE_CATEGORY_SLUGS = CATEGORIES.filter((c) => c.group === "explore").map(
  (c) => c.id,
);

const GATE_TO_CATEGORY_MAP: Readonly<Record<ExploreCategory, string>> = {
  maths: "school-maths",
  science: "school-science",
  space: "space",
  nature_animals: "nature-animals",
  how_things_work: "how-things-work",
  coding_tech: "coding-tech",
  arts_music_crafts: "arts-music-crafts",
  sports: "sports",
  languages: "languages",
  money_basics: "money-basics",
  places_cultures: "places-cultures",
  careers: "careers",
  restricted: "how-things-work",
  blocked: "how-things-work",
  safety: "how-things-work",
  none: "how-things-work",
};

/** Maps a C3 gate explore category (or legacy subject string) into a catalog category slug. */
export function resolveCategorySlugFromGate(gateCategory: string | null | undefined): string {
  if (!gateCategory) return "how-things-work";
  const normalized = gateCategory.trim().toLowerCase();
  if (CATEGORIES_BY_ID[normalized]) return normalized;
  if (normalized in GATE_TO_CATEGORY_MAP) {
    return GATE_TO_CATEGORY_MAP[normalized as ExploreCategory];
  }
  const hyphenated = normalized.replace(/_/g, "-");
  if (CATEGORIES_BY_ID[hyphenated]) return hyphenated;
  return "how-things-work";
}
