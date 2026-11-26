import type {
  ComebackCardDto,
  GapMapConceptNode,
  GapMapResponse,
  HomeDashboardResponse,
  QuestDto,
} from "@gaps/contracts";
import type { StatusType } from "@/components/ui/StatusIcon";

export const SHORT_CHAPTER_NAMES: Record<string, string> = {
  A: "Meet them",
  B: "Operations",
  C: "In the world",
};

const WEEK_DAYS = [
  { letter: "M", name: "Monday" },
  { letter: "T", name: "Tuesday" },
  { letter: "W", name: "Wednesday" },
  { letter: "T", name: "Thursday" },
  { letter: "F", name: "Friday" },
  { letter: "S", name: "Saturday" },
  { letter: "S", name: "Sunday" },
] as const;

export interface WeekDayState {
  letter: string;
  name: string;
  isActive: boolean;
  isToday: boolean;
}

/**
 * Formats a UTC Date to YYYY-MM-DD in Asia/Kolkata per AGENTS.md time conventions.
 */
function toIstDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Returns Monday-first index (0..6) in Asia/Kolkata. */
function getIstWeekdayIndex(date: Date): number {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
  }).format(date);
  switch (weekday) {
    case "Mon":
      return 0;
    case "Tue":
      return 1;
    case "Wed":
      return 2;
    case "Thu":
      return 3;
    case "Fri":
      return 4;
    case "Sat":
      return 5;
    case "Sun":
      return 6;
    default:
      return 0;
  }
}

/**
 * Client fallback for Home week rhythm because GET /api/v1/home does not yet return
 * `weekRhythm[7]` in HomeDashboardResponse. Marks today in Asia/Kolkata and reflects
 * activity today when quest progress or a same-day comeback card exists.
 */
export function buildFallbackWeekRhythm(
  home: HomeDashboardResponse,
  now: Date = new Date(),
): WeekDayState[] {
  const todayIdx = getIstWeekdayIndex(now);
  const todayIst = toIstDateKey(now);
  const hasTodayQuestActivity = home.dailyQuest.slots.some((slot) => slot.completed);
  const hasTodayComeback = Boolean(
    home.recentComebackCard &&
    toIstDateKey(new Date(home.recentComebackCard.createdAt)) === todayIst,
  );
  const isActiveToday = hasTodayQuestActivity || hasTodayComeback;

  return WEEK_DAYS.map((day, idx) => ({
    letter: day.letter,
    name: day.name,
    isToday: idx === todayIdx,
    isActive: idx === todayIdx ? isActiveToday : false,
  }));
}

export type ContinueHeroVariant = "first_visit" | "strand_complete" | "continue";

export interface ContinueBlockData {
  variant: ContinueHeroVariant;
  focusConceptId: string;
  title: string;
  focusStatus: StatusType;
  subtitleCopy: string;
  primaryLabel: string;
  primaryHref: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}

export interface ComebackBlockData {
  card: ComebackCardDto;
}

export interface QuestBlockData {
  quest: QuestDto;
}

export interface GapMapSummaryCounts {
  canDo: number;
  gettingThere: number;
  toWorkOn: number;
  toExplore: number;
}

export interface GapMapChapterPreview {
  id: string;
  title: string;
  shortName: string;
  concepts: GapMapConceptNode[];
}

export interface GapMapPreviewBlockData {
  chapters: GapMapChapterPreview[];
  allConcepts: GapMapConceptNode[];
  counts: GapMapSummaryCounts;
}

export type HomeBlock =
  | { type: "card.continue"; data: ContinueBlockData }
  | { type: "card.comeback"; data: ComebackBlockData }
  | { type: "card.quest"; data: QuestBlockData }
  | { type: "card.gapmap_preview"; data: GapMapPreviewBlockData };

function resolveContinueSubtitle(home: HomeDashboardResponse): string {
  const dueReview = home.dueReviews[0];
  if (dueReview) {
    return `We'll start with a quick check on ${dueReview.conceptTitle}.`;
  }
  switch (home.focusConcept.status) {
    case "needs_support":
      return "Let's work on this together, one step at a time.";
    case "developing":
      return "You're getting there. Keep going.";
    case "not_assessed":
      return "Let's see what you already know.";
    default:
      return "Keep building on what you already know.";
  }
}

function buildContinueHref(home: HomeDashboardResponse): string {
  if (home.activeSession) {
    if (home.activeSession.mode === "lesson" && home.activeSession.lessonId) {
      return `/lesson/${home.activeSession.lessonId}`;
    }
    return `/session?sessionId=${encodeURIComponent(home.activeSession.id)}&mode=${encodeURIComponent(home.activeSession.mode)}`;
  }
  const dueReview = home.dueReviews[0];
  if (dueReview) {
    return `/session?conceptId=${encodeURIComponent(dueReview.conceptId)}&mode=review`;
  }
  return `/session?conceptId=${encodeURIComponent(home.focusConcept.id)}&mode=learn`;
}

function isStatusValid(status: string): status is StatusType {
  return (
    status === "not_assessed" ||
    status === "needs_support" ||
    status === "developing" ||
    status === "demonstrated" ||
    status === "retained"
  );
}

/**
 * Derives the Continue hero block payload strictly from existing GET /api/v1/home
 * and GET /api/v1/gapmap data.
 */
export function buildContinueBlockData(
  home: HomeDashboardResponse,
  gapMap: GapMapResponse | null,
): ContinueBlockData {
  const focusStatus: StatusType = isStatusValid(home.focusConcept.status)
    ? home.focusConcept.status
    : "not_assessed";

  const fractionConcepts = gapMap
    ? gapMap.concepts.filter(
        (c) => c.chapterId === "A" || c.chapterId === "B" || c.chapterId === "C",
      )
    : [];

  const assessedCount = fractionConcepts.filter((c) => c.status !== "not_assessed").length;
  const isStrandComplete =
    fractionConcepts.length > 0 &&
    fractionConcepts.every((c) => c.status === "demonstrated" || c.status === "retained") &&
    !home.activeSession &&
    home.dueReviews.length === 0;

  if (isStrandComplete) {
    return {
      variant: "strand_complete",
      focusConceptId: home.focusConcept.id,
      title: "You've explored every fraction skill!",
      focusStatus,
      subtitleCopy: "Choose a quick review to keep your skills sharp.",
      primaryLabel: "Review something",
      primaryHref: `/session?conceptId=${encodeURIComponent(home.focusConcept.id)}&mode=review`,
    };
  }

  const isFirstVisit =
    !home.activeSession &&
    home.dueReviews.length === 0 &&
    focusStatus === "not_assessed" &&
    home.student.sparksTotal === 0 &&
    assessedCount === 0 &&
    !home.dailyQuest.slots.some((slot) => slot.completed);

  if (isFirstVisit) {
    return {
      variant: "first_visit",
      focusConceptId: home.focusConcept.id,
      title: "Let's find your starting point",
      focusStatus: "not_assessed",
      subtitleCopy: "Take a short check, or jump right into Parts of a whole.",
      primaryLabel: "Quick check (3 min)",
      primaryHref: "/session?mode=quick_check",
      secondaryLabel: "Just start",
      secondaryHref: `/session?conceptId=${encodeURIComponent(home.focusConcept.id)}&mode=learn`,
    };
  }

  return {
    variant: "continue",
    focusConceptId: home.focusConcept.id,
    title: home.focusConcept.studentTitle,
    focusStatus,
    subtitleCopy: resolveContinueSubtitle(home),
    primaryLabel: "Continue learning",
    primaryHref: buildContinueHref(home),
  };
}

/**
 * Counts concepts across the 4 student-facing summary buckets.
 * Retains ("Locked in") count toward "you can do" per DESIGN & prompt spec.
 */
export function summarizeGapMapCounts(gapMap: GapMapResponse): GapMapSummaryCounts {
  return {
    canDo: gapMap.summary.demonstratedCount + gapMap.summary.retainedCount,
    gettingThere: gapMap.summary.developingCount,
    toWorkOn: gapMap.summary.needsSupportCount,
    toExplore: gapMap.summary.notAssessedCount,
  };
}

/**
 * Maps GET /api/v1/home and GET /api/v1/gapmap payloads into typed UI blocks
 * for the Home element registry (adapting absent Prompt 1B server `blocks`).
 */
export function buildHomeBlocks(
  home: HomeDashboardResponse,
  gapMap: GapMapResponse | null,
): HomeBlock[] {
  const blocks: HomeBlock[] = [
    {
      type: "card.continue",
      data: buildContinueBlockData(home, gapMap),
    },
  ];

  if (home.recentComebackCard && !home.recentComebackCard.seenAt) {
    blocks.push({
      type: "card.comeback",
      data: { card: home.recentComebackCard },
    });
  }

  blocks.push({
    type: "card.quest",
    data: { quest: home.dailyQuest },
  });

  if (gapMap) {
    const chapters: GapMapChapterPreview[] = [...gapMap.chapters]
      .sort((a, b) => a.ord - b.ord)
      .map((chapter) => ({
        id: chapter.id,
        title: chapter.title,
        shortName: SHORT_CHAPTER_NAMES[chapter.id] ?? chapter.title,
        concepts: gapMap.concepts
          .filter((concept) => concept.chapterId === chapter.id)
          .sort((a, b) => a.topoOrder - b.topoOrder),
      }));

    blocks.push({
      type: "card.gapmap_preview",
      data: {
        chapters,
        allConcepts: gapMap.concepts,
        counts: summarizeGapMapCounts(gapMap),
      },
    });
  }

  return blocks;
}

/** Maps API quest slot kinds to student-facing labels and token classes. */
export function mapQuestSlotAppearance(kind: QuestDto["slots"][number]["kind"]): {
  label: string;
  chipClass: string;
} {
  switch (kind) {
    case "review":
      return {
        label: "Review",
        chipClass: "bg-green-soft text-green-ink",
      };
    case "challenge":
      return {
        label: "Stretch",
        chipClass: "bg-honey-soft text-honey-ink md:bg-surface/90",
      };
    case "learn":
    default:
      return {
        label: "Practice",
        chipClass: "bg-primary-soft text-primary-deep",
      };
  }
}
