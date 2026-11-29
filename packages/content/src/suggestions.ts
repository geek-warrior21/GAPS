import type { IconId } from "./icons";

export const LEARNER_LEVEL_KEYS = [
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "college",
  "other",
] as const;

export type LearnerLevelKey = (typeof LEARNER_LEVEL_KEYS)[number];

export type SuggestionPick =
  | {
      readonly kind: "course";
      readonly id: string;
      readonly courseId: string;
    }
  | {
      readonly kind: "explore_topic";
      readonly id: string;
      readonly title: string;
      readonly topicText: string;
      readonly categoryId: string;
      readonly icon: IconId;
      readonly description: string;
    };

/**
 * Hand-curated explore picks per learner level (3-6 per level, never AI-generated at query time).
 * Curated courses matching the learner's numeric level are computed from CURATED_COURSES.
 */
export const SUGGESTIONS_BY_LEVEL: Readonly<Record<LearnerLevelKey, readonly SuggestionPick[]>> = {
  "6": [
    { kind: "course", id: "pick-6-fractions", courseId: "MATH-FRACTIONS" },
    { kind: "course", id: "pick-6-electricity", courseId: "SCI-ELECTRICITY" },
    {
      kind: "explore_topic",
      id: "pick-6-solar-system",
      title: "Solar system & moons",
      topicText: "How planets orbit the Sun",
      categoryId: "space",
      icon: "planet",
      description: "Explore why planets stay in orbit and what makes moons different.",
    },
    {
      kind: "explore_topic",
      id: "pick-6-volcanoes",
      title: "Volcanoes & Earth's crust",
      topicText: "How volcanoes erupt",
      categoryId: "nature-animals",
      icon: "mountain",
      description: "See how magma rises beneath Earth's crust to build volcanoes.",
    },
    {
      kind: "explore_topic",
      id: "pick-6-bicycles",
      title: "How bicycles work",
      topicText: "How gears and brakes work on a bicycle",
      categoryId: "how-things-work",
      icon: "gear",
      description: "Discover how pedals, chains, and gears multiply your effort.",
    },
    {
      kind: "explore_topic",
      id: "pick-6-saving",
      title: "Saving & pocket budgets",
      topicText: "Smart saving and budgeting basics",
      categoryId: "money-basics",
      icon: "coin",
      description: "Learn how needs, wants, and goals fit into a simple plan.",
    },
  ],
  "7": [
    { kind: "course", id: "pick-7-fractions", courseId: "MATH-FRACTIONS" },
    { kind: "course", id: "pick-7-electricity", courseId: "SCI-ELECTRICITY" },
    {
      kind: "explore_topic",
      id: "pick-7-photosynthesis",
      title: "How plants make food",
      topicText: "Photosynthesis in green leaves",
      categoryId: "nature-animals",
      icon: "leaf",
      description: "Trace how sunlight, water, and air turn into plant energy.",
    },
    {
      kind: "explore_topic",
      id: "pick-7-magnets",
      title: "Magnets & invisible fields",
      topicText: "How magnets and electromagnets work",
      categoryId: "how-things-work",
      icon: "magnet",
      description: "See why poles attract or push apart and how coils make magnets.",
    },
    {
      kind: "explore_topic",
      id: "pick-7-loops",
      title: "Coding with loops",
      topicText: "How loops and patterns work in programming",
      categoryId: "coding-tech",
      icon: "code",
      description: "Turn repeated instructions into clean, predictable patterns.",
    },
    {
      kind: "explore_topic",
      id: "pick-7-stars",
      title: "Life of a star",
      topicText: "How stars form and shine",
      categoryId: "space",
      icon: "telescope",
      description: "Follow nebulae as gravity heats gas into shining stars.",
    },
  ],
  "8": [
    { kind: "course", id: "pick-8-fractions", courseId: "MATH-FRACTIONS" },
    { kind: "course", id: "pick-8-electricity", courseId: "SCI-ELECTRICITY" },
    {
      kind: "explore_topic",
      id: "pick-8-sound",
      title: "Sound waves & pitch",
      topicText: "How sound travels and why pitch changes",
      categoryId: "how-things-work",
      icon: "headphones",
      description: "Connect vibrations, frequency, and air pressure to music.",
    },
    {
      kind: "explore_topic",
      id: "pick-8-oceans",
      title: "Ocean currents & climate",
      topicText: "How ocean currents shape weather and life",
      categoryId: "places-cultures",
      icon: "globe",
      description: "Map Earth's underwater rivers and how they move heat.",
    },
    {
      kind: "explore_topic",
      id: "pick-8-algorithms",
      title: "Sorting & search steps",
      topicText: "How binary search finds answers fast",
      categoryId: "coding-tech",
      icon: "puzzle",
      description: "Cut big searches in half using step-by-step thinking.",
    },
    {
      kind: "explore_topic",
      id: "pick-8-optics",
      title: "Rainbows & bending light",
      topicText: "Refraction and why prisms split white light",
      categoryId: "how-things-work",
      icon: "prism",
      description: "See how glass bends wavelengths to reveal hidden colours.",
    },
  ],
  "9": [
    {
      kind: "explore_topic",
      id: "pick-9-newton",
      title: "Motion & Newton's laws",
      topicText: "Forces, inertia, and Newton's three laws",
      categoryId: "how-things-work",
      icon: "atom",
      description: "Understand why objects keep moving and how forces accelerate mass.",
    },
    {
      kind: "explore_topic",
      id: "pick-9-cells",
      title: "Inside living cells",
      topicText: "Cell organelles and how cells power life",
      categoryId: "nature-animals",
      icon: "microscope",
      description: "Tour the nucleus, membranes, and energy factories inside a cell.",
    },
    {
      kind: "explore_topic",
      id: "pick-9-logic",
      title: "Binary & computer logic",
      topicText: "How transistors and logic gates count in binary",
      categoryId: "coding-tech",
      icon: "code",
      description: "See how 1s and 0s combine to make decisions inside a chip.",
    },
    {
      kind: "explore_topic",
      id: "pick-9-compound",
      title: "Interest & compounding",
      topicText: "Simple vs compound growth in everyday money",
      categoryId: "money-basics",
      icon: "coin",
      description: "Compare linear growth with compounding over time.",
    },
  ],
  "10": [
    {
      kind: "explore_topic",
      id: "pick-10-genetics",
      title: "DNA & inheritance",
      topicText: "How DNA encodes traits across generations",
      categoryId: "nature-animals",
      icon: "dna",
      description: "Follow how genes carry instructions from parents to offspring.",
    },
    {
      kind: "explore_topic",
      id: "pick-10-reactions",
      title: "Chemical reactions",
      topicText: "Acids, bases, and balanced chemical equations",
      categoryId: "how-things-work",
      icon: "flask",
      description: "Count atoms before and after reactions to balance equations.",
    },
    {
      kind: "explore_topic",
      id: "pick-10-trigonometry",
      title: "Triangles & heights",
      topicText: "Using right-triangle ratios to measure tall things",
      categoryId: "how-things-work",
      icon: "ruler",
      description: "Measure distant buildings and shadows with angles and ratios.",
    },
    {
      kind: "explore_topic",
      id: "pick-10-exoplanets",
      title: "Hunting exoplanets",
      topicText: "How telescopes find planets around other stars",
      categoryId: "space",
      icon: "telescope",
      description: "Spot distant worlds using tiny dips in starlight.",
    },
  ],
  "11": [
    {
      kind: "explore_topic",
      id: "pick-11-calculus",
      title: "Rates of change",
      topicText: "Derivatives as instantaneous speed and slope",
      categoryId: "coding-tech",
      icon: "compass",
      description: "Connect smooth curves to changing speed moment by moment.",
    },
    {
      kind: "explore_topic",
      id: "pick-11-thermodynamics",
      title: "Heat engines & entropy",
      topicText: "How heat turns into work in engines and refrigerators",
      categoryId: "how-things-work",
      icon: "flame",
      description: "Understand energy flow, efficiency limits, and heat transfer.",
    },
    {
      kind: "explore_topic",
      id: "pick-11-harmony",
      title: "Music chords & ratios",
      topicText: "Why musical scales and chords sound harmonious",
      categoryId: "arts-music-crafts",
      icon: "music-note",
      description: "Link simple frequency ratios to octaves, fifths, and scales.",
    },
    {
      kind: "explore_topic",
      id: "pick-11-architecture",
      title: "Engineering careers",
      topicText: "What aerospace and civil engineers work on",
      categoryId: "careers",
      icon: "briefcase",
      description: "Explore how structural and systems engineers design real projects.",
    },
  ],
  "12": [
    {
      kind: "explore_topic",
      id: "pick-12-probability",
      title: "Bayes & reasoning under chance",
      topicText: "Updating beliefs with conditional probability",
      categoryId: "coding-tech",
      icon: "shapes",
      description: "See how new evidence shifts the odds cleanly.",
    },
    {
      kind: "explore_topic",
      id: "pick-12-relativity",
      title: "GPS & relativity",
      topicText: "Why GPS satellites adjust clocks for gravity and speed",
      categoryId: "space",
      icon: "planet",
      description: "See Einstein's time dilation at work in your phone's map.",
    },
    {
      kind: "explore_topic",
      id: "pick-12-cryptography",
      title: "Public-key secrets",
      topicText: "How modular arithmetic keeps web messages private",
      categoryId: "coding-tech",
      icon: "puzzle",
      description: "Share locked messages openly using one-way number patterns.",
    },
    {
      kind: "explore_topic",
      id: "pick-12-ecosystems",
      title: "Carbon & Earth cycles",
      topicText: "How oceans, forests, and atmosphere exchange carbon",
      categoryId: "nature-animals",
      icon: "seedling",
      description: "Track Earth's natural carbon reservoirs and balance.",
    },
  ],
  college: [
    {
      kind: "explore_topic",
      id: "pick-col-linear-alg",
      title: "Vectors & linear maps",
      topicText: "Visualizing matrices as stretching and rotating space",
      categoryId: "coding-tech",
      icon: "shapes",
      description: "Understand eigenvalues, projections, and transformations visually.",
    },
    {
      kind: "explore_topic",
      id: "pick-col-crispr",
      title: "How CRISPR edits DNA",
      topicText: "How guide RNA and Cas9 find exact DNA sequences",
      categoryId: "nature-animals",
      icon: "dna",
      description: "Explore microbial immune defence adapted into genome tools.",
    },
    {
      kind: "explore_topic",
      id: "pick-col-networks",
      title: "How the internet routes packets",
      topicText: "DNS, TCP packets, and routing across continents",
      categoryId: "coding-tech",
      icon: "globe",
      description: "Follow a request from your browser through routers and servers.",
    },
    {
      kind: "explore_topic",
      id: "pick-col-markets",
      title: "Inflation & central banks",
      topicText: "How interest rates influence prices and borrowing",
      categoryId: "money-basics",
      icon: "coin",
      description: "Connect money supply, prices, and central-bank decisions.",
    },
  ],
  other: [
    {
      kind: "explore_topic",
      id: "pick-other-volcanoes",
      title: "Volcanoes & plate tectonics",
      topicText: "Why volcanoes form along tectonic plate edges",
      categoryId: "nature-animals",
      icon: "mountain",
      description: "Discover what happens deep underground before an eruption.",
    },
    {
      kind: "explore_topic",
      id: "pick-other-stars",
      title: "Night sky navigation",
      topicText: "Reading constellations, stars, and Earth's tilt",
      categoryId: "space",
      icon: "planet",
      description: "Spot star patterns and see why seasons shift through the year.",
    },
    {
      kind: "explore_topic",
      id: "pick-other-photography",
      title: "Camera lenses & light",
      topicText: "How aperture, shutter speed, and focal length work",
      categoryId: "arts-music-crafts",
      icon: "camera",
      description: "Capture sharper, brighter photos by mastering exposure.",
    },
    {
      kind: "explore_topic",
      id: "pick-other-budget",
      title: "Personal budgeting basics",
      topicText: "Building a monthly saving and expense plan",
      categoryId: "money-basics",
      icon: "coin",
      description: "Organize regular expenses, emergency buffers, and goals.",
    },
  ],
} as const;

export function normalizeLearnerLevelKey(
  level: string | number | null | undefined,
): LearnerLevelKey {
  if (typeof level === "number") {
    const clamped = Math.min(12, Math.max(6, Math.round(level)));
    return String(clamped) as LearnerLevelKey;
  }
  if (!level) return "7";
  const clean = level.trim().toLowerCase();
  if (clean === "college" || clean === "other") return clean;
  if (LEARNER_LEVEL_KEYS.includes(clean as LearnerLevelKey)) {
    return clean as LearnerLevelKey;
  }
  return "7";
}
