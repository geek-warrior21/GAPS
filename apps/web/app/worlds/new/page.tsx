"use client";

import openTopicMessages from "@/messages/groups/openTopic.json";
import audienceMessages from "@/messages/groups/audience.json";
import { messageText } from "@/components/common/message-text";
import { serverErrorText, type ApiErrorBody } from "@/components/common/server-error-text";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  GuardrailRecommendation,
  CategoriesResponse,
  CategoryDto,
  CatalogOffer,
  CatalogSuggestionItem,
  CatalogSuggestionsResponse,
  CourseSummaryDto,
  CoursesResponse,
  CreateWorldResponse,
  WorldsHomeResponse,
  WorldsResponse,
} from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import worldsMessages from "@/messages/groups/worlds.json";
import {
  CatalogSearchBox,
  CategoryTile,
  fetchReadyNowOffers,
  ReadyNowOffers,
  CourseRow,
  GuardrailRecommendations,
  SuggestionRow,
} from "@/components/worlds";

// Only the message groups this file renders (student routes ship only these).
const messages = {
  worlds: worldsMessages,
  audience: audienceMessages,
  openTopic: openTopicMessages,
};

function formatSuggestionLevelLabel(level?: string | null): string {
  if (!level) return "you";
  const normalized = level.trim().toLowerCase();
  if (/^(6|7|8|9|10|11|12)$/.test(normalized)) {
    return `Class ${normalized}`;
  }
  switch (normalized) {
    case "class_6":
      return "Class 6";
    case "class_7":
      return "Class 7";
    case "class_8":
      return "Class 8";
    case "college":
      return "College";
    case "adult":
    case "other":
      return "independent learners";
    default:
      return "you";
  }
}

const BROWSE_CLASS_FILTERS = [6, 7, 8, 9, 10] as const;

export default function NewWorldPage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [suggestions, setSuggestions] = useState<CatalogSuggestionItem[]>([]);
  const [level, setLevel] = useState<string>("class_6");
  const [aiAllowed, setAiAllowed] = useState<boolean>(false);
  const [catalogSearchOnly, setCatalogSearchOnly] = useState<boolean>(false);
  const [existingCourseIds, setExistingCourseIds] = useState<Set<string>>(new Set());

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedClass, setSelectedClass] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [topicText, setTopicText] = useState("");
  // Session 15: "Ready now" offers for the typed text, shown before anything is generated.
  const [readyNow, setReadyNow] = useState<{
    text: string;
    offers: readonly CatalogOffer[];
  } | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [gatedNotice, setGatedNotice] = useState<{
    message: string;
    offerSolveWithMe: boolean;
    recommendations: readonly GuardrailRecommendation[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadCatalog() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;
      try {
        const [homeRes, catRes, courseRes, sugRes, worldsRes] = await Promise.all([
          fetch("/api/v1/home"),
          fetch("/api/v1/catalog/categories"),
          fetch("/api/v1/catalog/courses"),
          fetch("/api/v1/catalog/suggestions"),
          fetch("/api/v1/worlds?includeArchived=1"),
        ]);
        if (!active) return;

        if (homeRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as WorldsHomeResponse;
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          setHomeData(homeJson);
          setAiAllowed(homeJson.aiAllowed);
          setCatalogSearchOnly(homeJson.catalogSearchOnly ?? false);
        }
        if (catRes.ok) {
          const catJson = (await catRes.json()) as CategoriesResponse;
          setCategories(catJson.categories);
        }
        if (courseRes.ok) {
          const courseJson = (await courseRes.json()) as CoursesResponse;
          setCourses(courseJson.courses);
        }
        if (sugRes.ok) {
          const sugJson = (await sugRes.json()) as CatalogSuggestionsResponse;
          setSuggestions(sugJson.suggestions);
          setLevel(sugJson.level);
          setAiAllowed(sugJson.aiAllowed);
          setCatalogSearchOnly(sugJson.catalogSearchOnly ?? false);
        }
        if (worldsRes.ok) {
          const wJson = (await worldsRes.json()) as WorldsResponse;
          setExistingCourseIds(new Set(wJson.worlds.map((w) => w.courseId)));
        }
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load catalog.");
        }
      } finally {
        if (active && !redirecting) setIsLoading(false);
      }
    }
    void loadCatalog();
    return () => {
      active = false;
    };
  }, [router]);

  const sortedCategories = useMemo(
    () =>
      [...categories].sort((a, b) =>
        a.group === b.group ? a.ord - b.ord : a.group === "school" ? -1 : 1,
      ),
    [categories],
  );

  const filteredCourses = useMemo(() => {
    const qRaw = searchQuery.trim().toLowerCase();
    const classMatch = qRaw.match(/\b(?:class|grade|std)\s*(6|7|8|9|10|11|12)\b/i);
    const queryClass = classMatch ? Number.parseInt(classMatch[1]!, 10) : null;
    const qRemainder = classMatch
      ? qRaw.replace(classMatch[0], " ").replace(/\s+/g, " ").trim()
      : qRaw;
    const activeClass = selectedClass ?? queryClass;

    return courses.filter((c) => {
      if (selectedCategoryId && c.categoryId !== selectedCategoryId) return false;
      if (activeClass !== null) {
        if (c.gradeMin !== null && c.gradeMin > activeClass) return false;
        if (c.gradeMax !== null && c.gradeMax < activeClass) return false;
      }
      if (!qRemainder) return true;
      const haystack = [c.studentTitle, c.title, c.description, c.categoryTitle ?? ""]
        .join(" ")
        .toLowerCase();
      return qRemainder.split(/\s+/).every((tok) => haystack.includes(tok));
    });
  }, [courses, selectedCategoryId, selectedClass, searchQuery]);

  const createWorld = async (
    payload:
      | { courseId: string; origin: "suggested" | "browsed" | "typed" }
      | { topicText: string; origin: "typed" | "suggested"; skipCatalog?: boolean },
  ) => {
    if (busyAction) return;
    setBusyAction(true);
    setGatedNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/worlds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as CreateWorldResponse | { error?: ApiErrorBody };
      if (!res.ok || !("gated" in json)) {
        const msg = serverErrorText(
          "error" in json ? json.error : undefined,
          "Could not create this world.",
        );
        setError(msg);
        return;
      }
      if (json.gated) {
        setGatedNotice({
          message: messageText(json.messageRef, messages, json.message),
          offerSolveWithMe: json.offerSolveWithMe,
          recommendations: json.recommendations ?? [],
        });
        return;
      }
      router.push(`/worlds/${encodeURIComponent(json.world.id)}`);
    } catch {
      setError("Could not create this world.");
    } finally {
      setBusyAction(false);
    }
  };

  const handleTypedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = topicText.trim();
    if (trimmed.length < 2 || busyAction) return;
    // Catalog first: topics already in Gaps are offered before anything new is made.
    setBusyAction(true);
    const offers = await fetchReadyNowOffers(trimmed);
    setBusyAction(false);
    if (offers.length > 0) {
      setGatedNotice(null);
      setReadyNow({ text: trimmed, offers });
      return;
    }
    await createWorld({ topicText: trimmed, origin: "typed" });
  };

  if (isLoading) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="font-body text-sm font-bold text-muted">Loading world catalog…</p>
          </div>
        </main>
      </StudentShell>
    );
  }

  return (
    <StudentShell
      displayName={homeData?.student.displayName}
      sparksTotal={homeData?.student.sparksTotal}
    >
      <main className="flex-1 max-w-[1100px] w-full mx-auto px-4 md:px-6 py-5 md:py-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href="/worlds"
              prefetch={false}
              className="inline-flex min-h-[44px] items-center font-body text-[14px] font-bold text-primary hover:underline ui-focus-ring rounded-[var(--radius-sm)]"
            >
              Back to Worlds
            </Link>
            <h1 className="font-display font-bold text-[28px] md:text-[34px] text-ink leading-[1.1]">
              Add a new world
            </h1>
          </div>
        </div>

        {error && (
          <Card tone="feedback" padding="md" role="status">
            <p className="font-body text-[15px] font-semibold text-ink">{error}</p>
          </Card>
        )}

        {/* 1a. A3 (E3.3): under 13 on own rules, the box searches the lessons already in Gaps. */}
        {catalogSearchOnly && (
          <section aria-labelledby="new-world-search-heading" className="space-y-3">
            <Card tone="hero" padding="lg" className="space-y-4">
              <div className="space-y-1">
                <h2
                  id="new-world-search-heading"
                  className="font-display font-bold text-[22px] text-ink"
                >
                  {messages.worlds.catalogSearch.heading}
                </h2>
                <p className="font-body text-[14px] text-muted-on-sky">
                  {messages.worlds.catalogSearch.subheading}
                </p>
              </div>
              <CatalogSearchBox
                disabled={busyAction}
                onPick={(courseId) => void createWorld({ courseId, origin: "suggested" })}
              />
            </Card>
          </section>
        )}

        {/* 1. Typed topic box (only when AI is allowed) */}
        {aiAllowed && (
          <section aria-labelledby="new-world-typed-heading" className="space-y-3">
            <Card tone="hero" padding="lg" className="space-y-4">
              <div className="space-y-1">
                <h2
                  id="new-world-typed-heading"
                  className="font-display font-bold text-[22px] text-ink"
                >
                  What do you want to learn?
                </h2>
                <p className="font-body text-[14px] text-muted-on-sky">
                  Type any topic and Gaps will put together a custom world map for you.
                </p>
              </div>

              <form onSubmit={handleTypedSubmit} className="flex flex-col sm:flex-row gap-2.5">
                <label htmlFor="new-world-topic-input" className="sr-only">
                  What do you want to learn?
                </label>
                <input
                  id="new-world-topic-input"
                  data-testid="new-world-topic-input"
                  type="text"
                  value={topicText}
                  onChange={(e) => {
                    setTopicText(e.target.value);
                    setReadyNow(null);
                  }}
                  placeholder="Write any topic you want to learn"
                  className="flex-1 min-w-0 min-h-[46px] px-4 rounded-[var(--radius-md)] border-2 border-sky-lip bg-surface font-body text-[15px] text-ink placeholder:text-muted ui-focus-ring"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={busyAction || topicText.trim().length < 2}
                  data-testid="new-world-topic-submit"
                >
                  {busyAction ? "Creating…" : "Start world"}
                </Button>
              </form>

              {readyNow && (
                <ReadyNowOffers
                  offers={readyNow.offers}
                  disabled={busyAction}
                  onPick={(offer) =>
                    void createWorld({ courseId: offer.courseId, origin: "typed" })
                  }
                  onSomethingElse={() =>
                    void createWorld({
                      topicText: readyNow.text,
                      origin: "typed",
                      skipCatalog: true,
                    }).then(() => setReadyNow(null))
                  }
                />
              )}

              {gatedNotice && (
                <div
                  role="status"
                  data-testid="new-world-gated-notice"
                  className="rounded-[var(--radius-md)] bg-surface border border-feedback-line p-3.5 space-y-1.5"
                >
                  <p className="font-body text-[14px] text-ink">{gatedNotice.message}</p>
                  <GuardrailRecommendations
                    recommendations={gatedNotice.recommendations}
                    disabled={busyAction}
                    onPick={(rec) =>
                      void createWorld(
                        rec.kind === "course"
                          ? { courseId: rec.courseId, origin: "suggested" }
                          : { topicText: rec.title, origin: "suggested" },
                      )
                    }
                  />
                  {gatedNotice.offerSolveWithMe && (
                    <Link
                      href="/solve"
                      prefetch={false}
                      className="inline-flex min-h-[44px] items-center font-body text-[14px] font-bold text-primary hover:underline"
                    >
                      Try Solve with me
                    </Link>
                  )}
                </div>
              )}
            </Card>
          </section>
        )}

        {/* 2. Suggested for level */}
        {suggestions.length > 0 && (
          <section
            aria-labelledby="new-world-suggested-heading"
            className="space-y-3"
            data-testid="new-world-suggestions"
          >
            <h2
              id="new-world-suggested-heading"
              className="font-display font-bold text-[22px] text-ink"
            >
              Suggested for {formatSuggestionLevelLabel(level)}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {suggestions.map((sug) => (
                <SuggestionRow
                  key={sug.id}
                  suggestion={sug}
                  aiAllowed={aiAllowed}
                  disabled={busyAction}
                  onSelect={(item) =>
                    createWorld(
                      item.kind === "course"
                        ? { courseId: item.courseId, origin: "suggested" }
                        : { topicText: item.topicText, origin: "suggested" },
                    )
                  }
                />
              ))}
            </div>
          </section>
        )}

        {/* 3. Browse categories & courses */}
        <section
          aria-labelledby="new-world-browse-heading"
          className="space-y-4"
          data-testid="new-world-browse"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2
              id="new-world-browse-heading"
              className="font-display font-bold text-[22px] text-ink"
            >
              Browse
            </h2>
            <div className="w-full sm:w-72">
              <label htmlFor="catalog-search-input" className="sr-only">
                Search courses
              </label>
              <input
                id="catalog-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search courses"
                className="w-full min-h-[44px] px-3.5 rounded-[var(--radius-md)] border border-line bg-surface font-body text-[14px] text-ink placeholder:text-muted ui-focus-ring"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="font-body text-[13px] font-semibold text-muted">
              {selectedCategoryId ? "Filtered by category" : "All categories"}
            </p>
            {selectedCategoryId && (
              <button
                type="button"
                onClick={() => setSelectedCategoryId(null)}
                className="min-h-[44px] px-3 rounded-[var(--radius-sm)] font-body text-[13px] font-bold text-primary hover:bg-primary-soft cursor-pointer ui-focus-ring"
              >
                Show all categories
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {sortedCategories.map((cat) => (
              <CategoryTile
                key={cat.id}
                category={cat}
                selected={selectedCategoryId === cat.id}
                onSelect={(clicked) =>
                  setSelectedCategoryId((prev) => (prev === clicked.id ? null : clicked.id))
                }
              />
            ))}
          </div>

          {(selectedCategoryId === "school-maths" ||
            selectedCategoryId === "school-science" ||
            selectedCategoryId === null) && (
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Filter by class"
              data-testid="browse-class-filter"
            >
              <button
                type="button"
                aria-pressed={selectedClass === null}
                onClick={() => setSelectedClass(null)}
                className={`min-h-[44px] px-3.5 rounded-full border font-body text-[13px] font-bold transition-colors cursor-pointer ui-focus-ring ${
                  selectedClass === null
                    ? "border-primary bg-primary-soft text-primary-deep"
                    : "border-line bg-surface text-text hover:bg-surface-2"
                }`}
              >
                All classes
              </button>
              {BROWSE_CLASS_FILTERS.map((cls) => (
                <button
                  key={cls}
                  type="button"
                  aria-pressed={selectedClass === cls}
                  onClick={() => setSelectedClass((prev) => (prev === cls ? null : cls))}
                  className={`min-h-[44px] px-3.5 rounded-full border font-body text-[13px] font-bold transition-colors cursor-pointer ui-focus-ring ${
                    selectedClass === cls
                      ? "border-primary bg-primary-soft text-primary-deep"
                      : "border-line bg-surface text-text hover:bg-surface-2"
                  }`}
                >
                  Class {cls}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-3 pt-2">
            {filteredCourses.length === 0 ? (
              <Card tone="surface" padding="md">
                <p className="font-body text-[15px] text-muted">
                  No courses matched that search. Try clearing the filter.
                </p>
              </Card>
            ) : (
              filteredCourses.map((course) => (
                <CourseRow
                  key={course.id}
                  course={course}
                  alreadyAdded={existingCourseIds.has(course.id)}
                  disabled={busyAction}
                  onAdd={(picked) => createWorld({ courseId: picked.id, origin: "browsed" })}
                />
              ))
            )}
          </div>
        </section>
      </main>
    </StudentShell>
  );
}
