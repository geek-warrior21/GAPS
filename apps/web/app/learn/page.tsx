"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type {
  ConceptsResponse,
  CurriculumTopic,
  CurriculumTopicsResponse,
  HomeDashboardResponse,
  RecommendedNextAction,
  WorldDetailResponse,
  WorldsHomeResponse,
} from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import {
  toLegacyConceptsResponse,
  toLegacyHomeDashboard,
} from "@/components/worlds/legacy-adapters";
import { OpenTopicCard } from "@/components/learn/OpenTopicCard";
import {
  AtomIcon,
  HowLessonWorksStrip,
  LearnElementRenderer,
  RulerIcon,
} from "@/components/learn/learn-registry";
import {
  LEARN_VISITED_STORAGE_KEY,
  formatStudentNextActionTitle,
  getNextActionBadgeCopy,
  hasMultipleSubjects,
} from "@/components/learn/learn-helpers";
import { Card } from "@/components/ui/Card";
import { SparkIcon, SparksStar } from "@/components/ui/SparksStar";
import type { StatusType } from "@/components/ui/StatusIcon";

function BulbBadgeIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6" />
      <path d="M10 22h4" />
    </svg>
  );
}

function MaterialTestIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2v6" />
      <path d="M12 16v6" />
      <rect x="6" y="8" width="12" height="8" rx="2" />
    </svg>
  );
}

/**
 * The single entry link into a topic's primary or in-progress lesson.
 * A lesson whose content is not yet servable hides entry cleanly.
 */
function LessonEntryButton({
  topic,
  testId,
  className,
}: {
  topic: CurriculumTopic | undefined;
  testId: string;
  className: string;
}) {
  if (!topic?.entryLessonId) return null;
  if (topic.lessonAvailable === false) {
    return (
      <span
        data-testid={`${testId}-unavailable`}
        className="px-4 py-2.5 bg-surface-2 text-muted border border-line rounded-[var(--radius-md)] font-body text-[14px] font-bold"
      >
        This lesson is coming soon
      </span>
    );
  }
  return (
    <Link href={`/lesson/${topic.entryLessonId}`} data-testid={testId} className={className}>
      <span>{topic.entryIsResume ? "Continue lesson" : "Start lesson"}</span>
    </Link>
  );
}

export default function LearnPage() {
  const router = useRouter();
  const [selectedSubject, setSelectedSubject] = useState<"maths" | "science">("maths");
  const [conceptsData, setConceptsData] = useState<ConceptsResponse | null>(null);
  const [homeData, setHomeData] = useState<HomeDashboardResponse | null>(null);
  const [nextAction, setNextAction] = useState<RecommendedNextAction | null>(null);
  const [topics, setTopics] = useState<CurriculumTopic[]>([]);
  const [openTopicEntry, setOpenTopicEntry] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [howItWorksOpen, setHowItWorksOpen] = useState<boolean>(false);
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({ A: true });

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;
      try {
        try {
          const seen = window.localStorage.getItem(LEARN_VISITED_STORAGE_KEY);
          if (!seen) {
            setHowItWorksOpen(true);
            window.localStorage.setItem(LEARN_VISITED_STORAGE_KEY, "1");
          }
        } catch {
          // ignore localStorage failures
        }
        const [homeRes, worldsRes] = await Promise.all([
          fetch("/api/v1/home"),
          fetch("/api/v1/worlds"),
        ]);

        if (homeRes.status === 401 || worldsRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }

        let targetWorldId: string | undefined;
        if (homeRes.ok) {
          const homeJson: WorldsHomeResponse = await homeRes.json();
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          setHomeData(toLegacyHomeDashboard(homeJson));
          targetWorldId =
            homeJson.continue?.worldId ??
            homeJson.worlds.find((w) => w.status === "active")?.id ??
            homeJson.worlds[0]?.id;
        }

        if (!targetWorldId && worldsRes.ok) {
          const worldsJson = (await worldsRes.json()) as { worlds?: Array<{ id: string }> };
          targetWorldId = worldsJson.worlds?.[0]?.id;
        }

        if (!targetWorldId) {
          setConceptsData({ chapters: [] });
          return;
        }

        const detailRes = await fetch(`/api/v1/worlds/${encodeURIComponent(targetWorldId)}`);
        if (!detailRes.ok) {
          throw new Error("Could not load your lessons just now.");
        }

        const detailJson: WorldDetailResponse = await detailRes.json();
        setConceptsData(toLegacyConceptsResponse(detailJson));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load your lessons just now.");
      } finally {
        if (!redirecting) setIsLoading(false);
      }
    }

    void loadData();
  }, [router]);

  useEffect(() => {
    async function fetchTopics() {
      try {
        const res = await fetch("/api/v1/curriculum/topics");
        if (res.ok) {
          const json: CurriculumTopicsResponse = await res.json();
          setTopics(json.topics);
          setOpenTopicEntry(json.openTopicEntry === true);
        }
      } catch {
        // Lesson entry buttons stay hidden until topics load.
      }
    }
    void fetchTopics();
  }, []);

  const topicById = (id: string) => topics.find((t) => t.id === id);
  const nextActionUnavailable =
    nextAction !== null &&
    topics.some((t) => t.entryLessonId === nextAction.lessonId && t.lessonAvailable === false);

  useEffect(() => {
    async function fetchNextAction() {
      try {
        const res = await fetch(`/api/v1/curriculum/next-action?subject=${selectedSubject}`);
        if (res.ok) {
          const json: RecommendedNextAction = await res.json();
          setNextAction(json);
        }
      } catch {
        // Ignore background fetch error
      }
    }
    void fetchNextAction();
  }, [selectedSubject]);

  const handleToggleChapter = (chapterId: string) => {
    setExpandedChapters((prev) => ({
      ...prev,
      [chapterId]: !prev[chapterId],
    }));
  };

  const handleStartConcept = (conceptId: string, status: StatusType) => {
    const mode = status === "demonstrated" || status === "retained" ? "review" : "learn";
    router.push(`/session?conceptId=${conceptId}&mode=${mode}`);
  };

  const showSubjectToggle = topics.length === 0 || hasMultipleSubjects(topics);
  const sparksTotal = homeData?.student.sparksTotal ?? 0;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-ground paper flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="font-body text-[15px] font-semibold text-muted">Loading your lessons…</p>
        </div>
      </div>
    );
  }

  if (error || !conceptsData) {
    return (
      <StudentShell displayName={homeData?.student.displayName} sparksTotal={sparksTotal}>
        <main className="flex-1 flex items-center justify-center p-4">
          <Card tone="surface" padding="lg" className="max-w-md w-full text-center space-y-4">
            <p className="font-body text-[15px] font-semibold text-ink">
              {error || "Could not load your lessons just now."}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-primary hover:bg-primary-deep text-white font-body font-bold rounded-[var(--radius-md)] text-[15px] cursor-pointer ui-focus-ring"
            >
              Try again
            </button>
          </Card>
        </main>
      </StudentShell>
    );
  }

  return (
    <StudentShell displayName={homeData?.student.displayName} sparksTotal={sparksTotal}>
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-6 py-5 md:py-8 space-y-5">
        {/* Top Row: "Learn" + SparksStar */}
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display font-bold text-[28px] md:text-[34px] text-ink leading-[1.1]">
            Learn
          </h1>
          <SparksStar value={sparksTotal} />
        </div>

        {/* Segmented Maths / Science pill toggle */}
        {showSubjectToggle ? (
          <div
            role="tablist"
            aria-label="Choose subject"
            className="inline-flex items-center gap-1 p-1 rounded-full bg-surface border border-line"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedSubject === "maths"}
              data-testid="tab-subject-maths"
              onClick={() => setSelectedSubject("maths")}
              className={`min-h-[44px] px-4 py-1.5 rounded-full font-body text-[15px] font-bold inline-flex items-center gap-2 transition-colors cursor-pointer ui-focus-ring ${
                selectedSubject === "maths" ? "bg-primary text-white" : "text-muted hover:text-ink"
              }`}
            >
              <RulerIcon />
              <span>Maths</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedSubject === "science"}
              data-testid="tab-subject-science"
              onClick={() => setSelectedSubject("science")}
              className={`min-h-[44px] px-4 py-1.5 rounded-full font-body text-[15px] font-bold inline-flex items-center gap-2 transition-colors cursor-pointer ui-focus-ring ${
                selectedSubject === "science"
                  ? "bg-primary text-white"
                  : "text-muted hover:text-ink"
              }`}
            >
              <AtomIcon />
              <span>Science</span>
            </button>
          </div>
        ) : null}

        {/* Collapsible "How a lesson works" 4-step strip */}
        <HowLessonWorksStrip
          open={howItWorksOpen}
          onToggle={() => setHowItWorksOpen((prev) => !prev)}
        />

        {/* Recommended Next Action on Return (clean student copy, zero internal reason codes) */}
        {nextAction && nextAction.actionType !== "start_objective" && !nextActionUnavailable ? (
          <Card
            tone={
              nextAction.actionType === "revisit_unresolved"
                ? "feedback"
                : nextAction.actionType === "fresh_check"
                  ? "hero"
                  : "green"
            }
            padding="md"
            data-testid="next-action-card"
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`px-3 py-1 rounded-full font-body text-[13px] font-bold ${
                  nextAction.actionType === "revisit_unresolved"
                    ? "bg-orange-soft text-orange-ink border border-feedback-line"
                    : nextAction.actionType === "fresh_check"
                      ? "bg-primary-soft text-primary-deep border border-primary-tint"
                      : "bg-green-soft text-green-ink border border-green-line"
                }`}
              >
                {getNextActionBadgeCopy(nextAction.actionType)}
              </span>
            </div>

            <div className="space-y-1">
              <h2 className="font-display text-[20px] font-bold text-ink">
                {formatStudentNextActionTitle(nextAction.title)}
              </h2>
              <p className="font-body text-[15px] text-text leading-[1.45]">
                {nextAction.description}
              </p>
            </div>

            <div className="pt-1 flex justify-end">
              <Link
                href={`/lesson/${nextAction.lessonId}`}
                data-testid="next-action-button"
                className="min-h-[44px] px-5 py-2.5 rounded-[var(--radius-md)] bg-primary hover:bg-primary-deep text-white font-body text-[15px] font-bold ui-btn-primary inline-flex items-center justify-center transition-colors ui-focus-ring"
              >
                {nextAction.ctaLabel}
              </Link>
            </div>
          </Card>
        ) : null}

        {openTopicEntry ? <OpenTopicCard /> : null}

        {/* MATHS VIEW */}
        {selectedSubject === "maths" ? (
          <div className="space-y-6">
            {/* Featured Interactive Maths Lesson */}
            <Card tone="hero" padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="px-3 py-1 rounded-full bg-surface border border-sky-lip font-body text-[13px] font-semibold text-primary-deep">
                  Interactive lesson
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-honey-soft border border-honey-lip font-body text-[13px] font-bold text-honey-ink tabular-nums">
                  <SparkIcon size={14} />
                  <span>+15 Sparks</span>
                </span>
              </div>

              <div className="space-y-1">
                <h2 className="font-display text-[20px] md:text-[22px] font-bold text-ink leading-[1.2]">
                  Fractions: Fair shares and parts of a whole
                </h2>
                <p className="font-body text-[15px] text-muted-on-sky leading-[1.45]">
                  Slice fraction strips, test your predictions, and check what you know with guided
                  visuals.
                </p>
              </div>

              <div className="pt-1 flex justify-end">
                <LessonEntryButton
                  topic={topicById("maths-frac-part")}
                  testId="start-maths-lesson-button"
                  className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary inline-flex items-center justify-center transition-colors ui-focus-ring"
                />
              </div>
            </Card>

            {/* Chapters as collapsible accordions (`card.chapter` + `card.concept_row`) */}
            <section aria-label="Chapters" className="space-y-4">
              <h2 className="font-display text-[20px] md:text-[22px] font-bold text-ink">
                Chapters
              </h2>
              <div className="space-y-3">
                {conceptsData.chapters.map((chapter) => (
                  <LearnElementRenderer
                    key={chapter.id}
                    block={{
                      id: `chapter-${chapter.id}`,
                      type: "card.chapter",
                      props: {
                        chapter,
                        expanded: Boolean(expandedChapters[chapter.id]),
                        onToggle: handleToggleChapter,
                        onStartConcept: handleStartConcept,
                      },
                    }}
                  />
                ))}
              </div>
            </section>
          </div>
        ) : null}

        {/* SCIENCE VIEW */}
        {selectedSubject === "science" ? (
          <div className="space-y-4">
            {/* Science Topic 1: Simple Circuits */}
            <Card tone="surface" padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[var(--radius-md)] bg-honey-soft text-honey-ink flex items-center justify-center shrink-0">
                    <BulbBadgeIcon />
                  </span>
                  <div>
                    <span className="block font-body text-[13px] font-semibold text-primary-deep">
                      Electricity and circuits
                    </span>
                    <h2 className="font-display text-[20px] font-bold text-ink leading-[1.2]">
                      Electric current and simple circuits
                    </h2>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-honey-soft border border-honey-lip font-body text-[13px] font-bold text-honey-ink tabular-nums">
                  <SparkIcon size={14} />
                  <span>+15 Sparks</span>
                </span>
              </div>

              <p className="font-body text-[15px] text-muted leading-[1.45]">
                Build and test a closed circuit loop. Flip switches, connect wires, predict what
                happens in open loops, and see the bulb glow.
              </p>

              <div className="pt-1 flex justify-end">
                <LessonEntryButton
                  topic={topicById("sci-elec-circuits")}
                  testId="start-circuits-lesson-button"
                  className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary inline-flex items-center justify-center transition-colors ui-focus-ring"
                />
              </div>
            </Card>

            {/* Science Topic 2: Conductors & Insulators */}
            <Card tone="surface" padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[var(--radius-md)] bg-green-soft text-green-ink flex items-center justify-center shrink-0">
                    <MaterialTestIcon />
                  </span>
                  <div>
                    <span className="block font-body text-[13px] font-semibold text-green-ink">
                      Materials and conduction
                    </span>
                    <h2 className="font-display text-[20px] font-bold text-ink leading-[1.2]">
                      Conductors and insulators: testing materials
                    </h2>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-honey-soft border border-honey-lip font-body text-[13px] font-bold text-honey-ink tabular-nums">
                  <SparkIcon size={14} />
                  <span>+15 Sparks</span>
                </span>
              </div>

              <p className="font-body text-[15px] text-muted leading-[1.45]">
                Test whether different materials let electric current flow through a loop. Compare a
                copper key and a rubber eraser.
              </p>

              <div className="pt-1 flex justify-end">
                <LessonEntryButton
                  topic={topicById("sci-elec-conductors")}
                  testId="start-conductors-lesson-button"
                  className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary inline-flex items-center justify-center transition-colors ui-focus-ring"
                />
              </div>
            </Card>
          </div>
        ) : null}
      </main>
    </StudentShell>
  );
}
