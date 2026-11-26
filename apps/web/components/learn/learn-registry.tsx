"use client";

import React from "react";
import { Card } from "@/components/ui/Card";
import { StatusIcon, type StatusType } from "@/components/ui/StatusIcon";
import {
  CONCEPT_STATUS_LABELS,
  HOW_A_LESSON_WORKS_STEPS,
  countChapterYouCanDo,
  getConceptRowCtaLabel,
  type LearnBlock,
} from "./learn-helpers";

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`text-muted shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
        expanded ? "rotate-180" : ""
      }`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function RulerIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" />
      <path d="m14.5 12.5 2-2" />
      <path d="m11.5 9.5 2-2" />
      <path d="m8.5 6.5 2-2" />
      <path d="m17.5 15.5 2-2" />
    </svg>
  );
}

export function AtomIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <path d="M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z" />
      <path d="M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z" />
    </svg>
  );
}

/** Registered element `card.concept_row` inside an expanded chapter accordion. */
export function ConceptRowElement({
  conceptId,
  studentTitle,
  status,
  onStart,
}: Extract<LearnBlock, { type: "card.concept_row" }>["props"]) {
  const statusLabel = CONCEPT_STATUS_LABELS[status] ?? CONCEPT_STATUS_LABELS.not_assessed;
  const ctaLabel = getConceptRowCtaLabel(status);

  return (
    <div
      data-testid={`concept-row-${conceptId}`}
      className="min-h-[56px] rounded-[var(--radius-md)] border border-line bg-surface-2/60 hover:bg-surface-2 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
    >
      <div className="flex items-center gap-3 min-w-0">
        <StatusIcon status={status} size={22} aria-hidden />
        <div className="min-w-0">
          <div className="font-body font-semibold text-[16px] text-ink leading-snug">
            {studentTitle}
          </div>
          <div className="font-body text-[13px] text-muted leading-tight mt-0.5">{statusLabel}</div>
        </div>
      </div>

      <button
        type="button"
        data-testid={`concept-cta-${conceptId}`}
        onClick={() => onStart(conceptId, status)}
        className="shrink-0 min-h-[44px] px-4 py-1.5 rounded-full border-2 border-line bg-surface hover:bg-primary-soft hover:border-primary-tint font-body font-bold text-[14px] text-primary-deep transition-colors cursor-pointer ui-focus-ring"
      >
        {ctaLabel}
      </button>
    </div>
  );
}

/** Registered element `card.chapter` accordion driven directly by the concept graph. */
export function ChapterAccordionElement({
  chapter,
  expanded,
  onToggle,
  onStartConcept,
}: Extract<LearnBlock, { type: "card.chapter" }>["props"]) {
  const { ready, total } = countChapterYouCanDo(chapter);
  const contentId = `chapter-panel-${chapter.id}`;

  return (
    <Card
      tone="surface"
      padding="none"
      className="rounded-[28px] overflow-hidden"
      data-testid={`chapter-accordion-${chapter.id}`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        data-testid={`chapter-toggle-${chapter.id}`}
        onClick={() => onToggle(chapter.id)}
        className="w-full px-5 py-4 md:px-6 md:py-5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-surface-2/50 transition-colors cursor-pointer ui-focus-ring"
      >
        <div className="min-w-0 space-y-0.5">
          <span className="block font-body text-[13px] font-semibold text-primary-deep">
            Chapter {chapter.id}
          </span>
          <h3 className="font-display font-bold text-[20px] leading-[1.2] text-ink">
            {chapter.title}
          </h3>
        </div>

        <div className="flex items-center gap-3 shrink-0 ml-auto">
          <div className="flex items-center gap-1" aria-hidden="true">
            {chapter.concepts.map((concept) => (
              <StatusIcon
                key={concept.id}
                status={concept.status as StatusType}
                size={14}
                aria-hidden
              />
            ))}
          </div>
          <span className="font-body text-[13px] font-semibold text-muted tabular-nums whitespace-nowrap">
            {ready} of {total} you can do
          </span>
          <ChevronIcon expanded={expanded} />
        </div>
      </button>

      {expanded ? (
        <div
          id={contentId}
          data-testid={`chapter-content-${chapter.id}`}
          className="px-4 pb-5 pt-2 md:px-6 border-t border-line space-y-2.5"
        >
          {chapter.concepts.map((concept) => (
            <LearnElementRenderer
              key={concept.id}
              block={{
                id: `concept-row-${concept.id}`,
                type: "card.concept_row",
                props: {
                  conceptId: concept.id,
                  studentTitle: concept.studentTitle,
                  status: concept.status as StatusType,
                  onStart: onStartConcept,
                },
              }}
            />
          ))}
        </div>
      ) : null}
    </Card>
  );
}

export const LEARN_ELEMENT_REGISTRY = {
  "card.chapter": ChapterAccordionElement,
  "card.concept_row": ConceptRowElement,
} as const;

export function LearnElementRenderer({ block }: { block: LearnBlock }) {
  if (block.type === "card.chapter") {
    return <ChapterAccordionElement {...block.props} />;
  }
  return <ConceptRowElement {...block.props} />;
}

/** Collapsible 4-step strip explaining how a lesson works on Learn. */
export function HowLessonWorksStrip({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Card tone="surface" padding="none" className="rounded-[24px] overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="how-lesson-works-steps"
        data-testid="how-lesson-works-toggle"
        onClick={onToggle}
        className="w-full px-4 py-3.5 md:px-5 flex items-center justify-between gap-3 text-left hover:bg-surface-2/50 transition-colors cursor-pointer ui-focus-ring"
      >
        <span className="font-body font-semibold text-[15px] text-ink">How a lesson works</span>
        <ChevronIcon expanded={open} />
      </button>

      {open ? (
        <ol
          id="how-lesson-works-steps"
          data-testid="how-lesson-works-steps"
          className="px-4 pb-4 pt-1 md:px-5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2"
        >
          {HOW_A_LESSON_WORKS_STEPS.map((step) => (
            <li
              key={step.number}
              className="rounded-[var(--radius-md)] bg-primary-soft border border-primary-tint px-3 py-2 flex items-center gap-2.5 font-body text-[14px] font-semibold text-ink"
            >
              <span className="h-6 w-6 rounded-full bg-primary text-white text-[13px] font-bold tabular-nums inline-flex items-center justify-center shrink-0">
                {step.number}
              </span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </Card>
  );
}
