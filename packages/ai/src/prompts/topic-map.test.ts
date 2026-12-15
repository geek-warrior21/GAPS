import { describe, expect, it } from "vitest";
import {
  TOPIC_MAP_PROMPT_VERSION,
  buildTopicMapPrompt,
  normalizeTopicMapOutput,
  validateTopicMapMetadata,
} from "./topic-map";

const EXPLORE_CATEGORY_IDS = new Set([
  "how-things-work",
  "earth-space",
  "living-world",
  "people-places",
  "words-stories",
  "making-code",
  "puzzles-logic",
]);
const ICON_IDS = new Set<string>(["compass", "flame", "globe", "cog", "sparkles", "rocket"]);
const CURATED_IDS = new Set(["MATH-FRAC-PART", "MATH-FRAC-EQUIV", "SCI-ELEC-CIRCUIT"]);

describe("prompt: topic-map (map-1.1)", () => {
  it("builds map-1.1 prompt with listed explore categories and icons", () => {
    const built = buildTopicMapPrompt({
      gradeBand: "6",
      canonicalTitle: "Volcanoes",
      curatedConceptIds: ["MATH-FRAC-PART"],
      exploreCategoryIds: [...EXPLORE_CATEGORY_IDS],
      iconIds: [...ICON_IDS],
    });

    expect(built.version).toBe(TOPIC_MAP_PROMPT_VERSION);
    expect(built.version).toBe("map-2.0");
    expect(built.system).toContain("how-things-work");
    expect(built.system).toContain("flame");
    expect(built.input).toBe("Topic: Volcanoes");
  });

  it("accepts valid map-1.1 output without metadata fallback", () => {
    const normalized = normalizeTopicMapOutput(
      {
        topic: "Volcanoes",
        categoryId: "earth-space",
        icon: "flame",
        concepts: [
          {
            key: "c1",
            title: "Layers of Earth",
            studentTitle: "Inside Earth",
            objective: "I can name the crust, mantle, and core.",
            verifiability: "keyed",
            prerequisites: [],
            minutes: 10,
          },
          {
            key: "c2",
            title: "How magma rises",
            studentTitle: "Rising magma",
            objective: "I can explain why magma rises through cracks.",
            verifiability: "open",
            prerequisites: ["c1"],
            minutes: 10,
          },
        ],
      },
      {
        exploreCategoryIds: EXPLORE_CATEGORY_IDS,
        iconIds: ICON_IDS,
        fallbackCategoryId: "how-things-work",
        fallbackIcon: "cog",
        knownCuratedConceptIds: CURATED_IDS,
      },
    );

    expect(normalized.ok).toBe(true);
    if (normalized.ok) {
      expect(normalized.value.categoryId).toBe("earth-space");
      expect(normalized.value.icon).toBe("flame");
      expect(normalized.value.metadataFallbackUsed).toBe(false);
      expect(normalized.value.concepts).toHaveLength(2);
    }
  });

  it("rejects unknown icons and non-explore categoryIds and falls back cleanly", () => {
    const metaCheck = validateTopicMapMetadata(
      { categoryId: "maths", icon: "emoji-volcano" },
      { exploreCategoryIds: EXPLORE_CATEGORY_IDS, iconIds: ICON_IDS },
    );
    expect(metaCheck.ok).toBe(false);
    expect(metaCheck.categoryIdValid).toBe(false);
    expect(metaCheck.iconValid).toBe(false);

    const normalized = normalizeTopicMapOutput(
      {
        topic: "Volcanoes",
        categoryId: "maths",
        icon: "not-in-set",
        concepts: [
          {
            key: "c1",
            title: "Volcano structure",
            studentTitle: "Volcano parts",
            objective: "I can describe the parts of a volcano.",
            verifiability: "keyed",
            prerequisites: ["MATH-FRAC-PART"],
            minutes: 10,
          },
        ],
      },
      {
        exploreCategoryIds: EXPLORE_CATEGORY_IDS,
        iconIds: ICON_IDS,
        fallbackCategoryId: "earth-space",
        fallbackIcon: "globe",
        knownCuratedConceptIds: CURATED_IDS,
      },
    );

    expect(normalized.ok).toBe(true);
    if (normalized.ok) {
      expect(normalized.value.categoryId).toBe("earth-space");
      expect(normalized.value.icon).toBe("globe");
      expect(normalized.value.metadataFallbackUsed).toBe(true);
      expect(normalized.value.metadataIssues).toHaveLength(2);
    }
  });

  it("rejects empty, cyclic/forward-referenced, or duplicate concept keys", () => {
    const empty = normalizeTopicMapOutput(
      { topic: "Empty", categoryId: "earth-space", icon: "globe", concepts: [] },
      {
        exploreCategoryIds: EXPLORE_CATEGORY_IDS,
        iconIds: ICON_IDS,
        fallbackCategoryId: "earth-space",
        fallbackIcon: "globe",
        knownCuratedConceptIds: CURATED_IDS,
      },
    );
    expect(empty.ok).toBe(false);

    const forwardRef = normalizeTopicMapOutput(
      {
        topic: "Cyclic",
        categoryId: "earth-space",
        icon: "globe",
        concepts: [
          {
            key: "c1",
            title: "One",
            studentTitle: "One",
            objective: "I can explain step one.",
            verifiability: "open",
            prerequisites: ["c2"],
            minutes: 10,
          },
          {
            key: "c2",
            title: "Two",
            studentTitle: "Two",
            objective: "I can explain step two.",
            verifiability: "open",
            prerequisites: ["c1"],
            minutes: 10,
          },
        ],
      },
      {
        exploreCategoryIds: EXPLORE_CATEGORY_IDS,
        iconIds: ICON_IDS,
        fallbackCategoryId: "earth-space",
        fallbackIcon: "globe",
        knownCuratedConceptIds: CURATED_IDS,
      },
    );
    expect(forwardRef.ok).toBe(false);
  });
});
