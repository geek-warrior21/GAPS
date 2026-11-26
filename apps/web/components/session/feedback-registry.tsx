"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import type { ComebackCardDto, RichTextDto, VisualSpecDto } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Frac } from "@/components/ui/Frac";
import { Mascot } from "@/components/ui/Mascot";
import { SparkIcon, SparksStar } from "@/components/ui/SparksStar";
import { Sprinkles } from "@/components/ui/Sprinkles";
import { StatusChip, StatusIcon, type StatusType } from "@/components/ui/StatusIcon";
import { BossCharacter } from "@/components/play/BossCharacter";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { VisualViewer } from "@/components/visuals/VisualViewer";
import {
  formatLitUpSparksBreakdown,
  formatSummaryEncouragement,
  getConceptStudentTitle,
  getHintButtonLabel,
  getMisconceptionFeedback,
  normalizeNotYetBodyText,
  parseFractionDisplayParts,
} from "./item-helpers";

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => true);
}

function GreenCheckCircleIcon({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="11" fill="var(--green-ink)" />
      <path
        d="M7.5 12.2 10.6 15.2 16.8 9"
        stroke="var(--surface)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SmallCheckDot() {
  return (
    <span
      className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-green-ink text-surface shrink-0"
      aria-hidden="true"
    >
      <svg viewBox="0 0 14 14" fill="none" className="h-3 w-3" aria-hidden="true">
        <path
          d="M3.2 7.2 5.8 9.8 10.8 4.4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export interface SessionFeedbackNotYetProps {
  misconceptionId?: string | null;
  hintSegments?: RichTextDto;
  fallbackMessage?: RichTextDto;
  fallbackText?: string | null;
  pictureExplanation?: {
    readonly visual: VisualSpecDto;
    readonly caption: string;
  } | null;
  previousAnswer: string;
  hintRungUsed: number;
  loadingHelp: boolean;
  inlineHelpText?: RichTextDto | null;
  onTryAgain: () => void;
  onHintOrExample: () => void;
}

export interface SessionFeedbackNotSimplifiedProps {
  message?: string;
}

export interface SessionFeedbackClarifyProps {
  rawText?: string;
}

export interface SessionFeedbackCorrectProps {
  assisted: boolean;
  sparksAwarded: number;
  onNext: () => void;
}

export interface SessionFeedbackEscalateProps {
  onTryEasier: () => void;
  onTakeBreak: () => void;
}

export interface HelpExplanationProps {
  title?: string;
  body: RichTextDto;
  visual?: VisualSpecDto;
  ctaLabel?: string;
  loading?: boolean;
  onAction: () => void;
}

export interface HelpWorkedExampleProps {
  title?: string;
  steps: readonly RichTextDto[];
  result: RichTextDto;
  ctaLabel?: string;
  loading?: boolean;
  onAction: () => void;
}

export interface CardComebackProps {
  comebackCard: ComebackCardDto;
}

export interface CelebrateLitUpProps {
  conceptId: string;
  previousStatus: StatusType;
  newStatus: "demonstrated" | "retained";
  sparksAwarded: number;
  comebackCard?: ComebackCardDto | null;
  nextConceptId?: string | null;
  nextConceptStatus?: StatusType;
  onKeepGoing: () => void;
  onTakeBreak: () => void;
}

export interface SummaryChangedSkill {
  readonly conceptId: string;
  readonly status: StatusType;
}

export interface SummarySessionProps {
  itemsDone: number;
  changedSkills: readonly SummaryChangedSkill[];
  sparksEarned: number;
  nextConceptId?: string | null;
  nextConceptStatus?: StatusType;
  note?: string | null;
  onBackHome: () => void;
}

export interface FeedbackBossResultProps {
  hit: boolean;
  onNext: () => void;
}

export interface BossWeakConceptItem {
  readonly conceptId: string;
  readonly status: StatusType;
}

export interface SummaryBossProps {
  chapterId: string;
  bossName: string;
  defeated: boolean;
  sparksEarned: number;
  weakConcepts: readonly BossWeakConceptItem[];
  onBackToPlay: () => void;
  onPractiseConcept: (conceptId: string) => void;
}

export interface SessionBlockPropsMap {
  "feedback.not_yet": SessionFeedbackNotYetProps;
  "feedback.not_simplified": SessionFeedbackNotSimplifiedProps;
  "feedback.clarify": SessionFeedbackClarifyProps;
  "feedback.correct": SessionFeedbackCorrectProps;
  "feedback.escalate": SessionFeedbackEscalateProps;
  "feedback.boss_result": FeedbackBossResultProps;
  "help.explanation": HelpExplanationProps;
  "help.worked_example": HelpWorkedExampleProps;
  "celebrate.lit_up": CelebrateLitUpProps;
  "card.comeback": CardComebackProps;
  "summary.session": SummarySessionProps;
  "summary.boss": SummaryBossProps;
}

export type SessionBlockType = keyof SessionBlockPropsMap;

export interface SessionSlotBlock<T extends SessionBlockType = SessionBlockType> {
  id: string;
  type: T;
  props: SessionBlockPropsMap[T];
}

export function FeedbackNotYetElement({
  misconceptionId,
  hintSegments,
  fallbackMessage,
  fallbackText,
  pictureExplanation,
  previousAnswer,
  hintRungUsed,
  loadingHelp,
  inlineHelpText,
  onTryAgain,
  onHintOrExample,
}: SessionFeedbackNotYetProps) {
  const misconceptionFeedback = getMisconceptionFeedback(misconceptionId);
  const heading = misconceptionFeedback ? "Not yet. Look again." : "Not yet. Here's a hint.";
  const fracParts = parseFractionDisplayParts(previousAnswer);

  const hintDisplaySegments =
    inlineHelpText && inlineHelpText.length > 0
      ? inlineHelpText
      : !misconceptionFeedback && hintSegments && hintSegments.length > 0
        ? hintSegments
        : null;

  return (
    <div data-testid="feedback-not-yet" className="space-y-3">
      <Card
        tone="feedback"
        padding="none"
        role="status"
        aria-live="polite"
        className="!rounded-[28px] !p-4"
      >
        <div className="flex items-start gap-3">
          <div className="shrink-0">
            <Mascot mood="thinking" size={46} />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="font-display font-bold text-[24px] md:text-[26px] leading-[1.2] text-ink">
              {heading}
            </h2>
            {misconceptionFeedback ? (
              <p className="font-body text-[17px] leading-[1.45] text-text">
                {misconceptionFeedback}
              </p>
            ) : hintDisplaySegments ? (
              <div className="font-body text-[17px] leading-[1.45] text-text">
                <RichTextViewer segments={hintDisplaySegments} />
              </div>
            ) : fallbackMessage && fallbackMessage.length > 0 ? (
              <div className="font-body text-[17px] leading-[1.45] text-text">
                <RichTextViewer
                  segments={fallbackMessage.map((seg, i) =>
                    i === 0 && seg.t === "text"
                      ? { ...seg, v: normalizeNotYetBodyText(seg.v) }
                      : seg,
                  )}
                />
              </div>
            ) : (
              <p className="font-body text-[17px] leading-[1.45] text-text">
                {normalizeNotYetBodyText(
                  fallbackText || "Take another look and give it another try.",
                )}
              </p>
            )}
          </div>
        </div>

        {pictureExplanation ? (
          <div className="mt-3 rounded-[16px] bg-surface border border-line p-3 space-y-1.5">
            <VisualViewer visual={pictureExplanation.visual} compactBar />
            <p className="font-body text-[13px] font-semibold text-muted leading-[1.35]">
              {pictureExplanation.caption}
            </p>
          </div>
        ) : null}
      </Card>

      {/* "Your answer" row */}
      <div
        data-testid="your-answer-row"
        className="rounded-[18px] bg-surface border border-line px-4 py-3 flex items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <p className="font-body text-[15px] font-bold text-ink leading-[1.3]">Your answer</p>
          <p className="font-body text-[14px] text-muted leading-[1.35]">
            It stays here so you can change it.
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-1 font-body font-bold text-[20px] text-ink tabular-nums">
          {fracParts ? (
            <>
              {fracParts.whole ? <span>{fracParts.whole}</span> : null}
              <Frac n={fracParts.n} d={fracParts.d} size="md" />
            </>
          ) : (
            <span>{previousAnswer}</span>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-col md:flex-row gap-2.5">
        <Button
          variant="primary"
          size="lg"
          onClick={onTryAgain}
          data-testid="not-yet-try-again-btn"
          className="w-full md:w-auto"
        >
          Try again
        </Button>
        <Button
          variant="quiet"
          size="md"
          onClick={onHintOrExample}
          disabled={loadingHelp}
          data-testid="not-yet-hint-btn"
          className="w-full md:w-auto"
        >
          {getHintButtonLabel(hintRungUsed)}
        </Button>
      </div>
    </div>
  );
}

export function FeedbackNotSimplifiedElement({ message }: SessionFeedbackNotSimplifiedProps) {
  return (
    <div
      data-testid="feedback-not-simplified"
      role="status"
      aria-live="polite"
      className="rounded-[var(--radius-md)] bg-honey-soft border border-honey-lip px-4 py-3 font-body text-[15px] font-semibold text-honey-ink leading-[1.4]"
    >
      {message || "That's equal to the answer! Can you write it in simplest form?"}
    </div>
  );
}

export function FeedbackClarifyElement() {
  return (
    <div
      data-testid="feedback-clarify"
      role="status"
      aria-live="polite"
      className="rounded-[var(--radius-md)] bg-primary-soft border border-primary-tint px-4 py-3 font-body text-[15px] font-semibold text-ink leading-[1.45]"
    >
      I couldn&apos;t read that. Try a fraction like <Frac n={3} d={4} size="sm" /> or a mixed
      number like <span className="font-bold tabular-nums">2</span>
      <Frac n={1} d={3} size="sm" />.
    </div>
  );
}

export function FeedbackCorrectElement({
  assisted,
  sparksAwarded,
  onNext,
}: SessionFeedbackCorrectProps) {
  return (
    <div
      data-testid="feedback-correct"
      role="status"
      aria-live="polite"
      className="rounded-[var(--radius-md)] bg-green-soft border border-green-line px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <GreenCheckCircleIcon size={22} />
        <p className="font-body text-[16px] font-bold text-green-ink leading-[1.35]">
          {assisted ? "Got it. Now try one without help." : "Yes! You did that on your own."}
        </p>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {sparksAwarded > 0 ? (
          <span
            data-testid="correct-sparks-pill"
            className="inline-flex items-center gap-1 rounded-full bg-honey-soft border border-honey-lip px-3 py-1 font-body text-[14px] font-bold text-honey-ink tabular-nums"
          >
            <SparkIcon size={14} />
            <span>+{sparksAwarded}</span>
          </span>
        ) : null}
        <Button
          variant="text"
          size="md"
          onClick={onNext}
          data-testid="correct-next-btn"
          className="!min-h-[44px] text-green-ink hover:bg-green-line/30"
        >
          Next
        </Button>
      </div>
    </div>
  );
}

export function FeedbackEscalateElement({
  onTryEasier,
  onTakeBreak,
}: SessionFeedbackEscalateProps) {
  return (
    <Card
      tone="surface"
      padding="lg"
      role="status"
      aria-live="polite"
      data-testid="feedback-escalate"
      className="w-full max-w-[540px] mx-auto text-center space-y-5 shadow-[0_2px_0_var(--line)]"
    >
      <div className="mx-auto w-20 h-20 rounded-full bg-tangerine-soft flex items-center justify-center">
        <Mascot mood="happy" size={64} />
      </div>

      <p className="font-body text-[18px] leading-[1.45] text-ink">
        This one&apos;s tricky. Let&apos;s try an easier one, and I&apos;ll let your teacher know
        you might like some help.
      </p>

      <div className="flex flex-col items-center gap-2">
        <Button
          variant="primary"
          size="lg"
          onClick={onTryEasier}
          className="w-full md:w-auto min-w-[220px]"
        >
          Try an easier one
        </Button>
        <Button variant="text" size="md" onClick={onTakeBreak}>
          Take a break
        </Button>
      </div>
    </Card>
  );
}

export function HelpExplanationElement({
  title = "Another way to see it",
  body,
  visual,
  ctaLabel = "Try it myself",
  loading = false,
  onAction,
}: HelpExplanationProps) {
  return (
    <Card
      tone="surface"
      padding="none"
      role="status"
      aria-live="polite"
      data-testid="help-explanation-card"
      className="paper-on-white p-5 md:p-7 space-y-5 shadow-[0_2px_0_var(--line)]"
    >
      <h2 className="font-display font-bold text-[24px] md:text-[26px] text-ink leading-[1.2]">
        {title}
      </h2>

      {visual ? (
        <div>
          <VisualViewer visual={visual} />
        </div>
      ) : null}

      <div className="font-body text-[17px] md:text-[18px] text-text leading-[1.45]">
        <RichTextViewer segments={body} />
      </div>

      <Button
        variant="primary"
        size="lg"
        onClick={onAction}
        disabled={loading}
        className="w-full md:w-auto"
      >
        {loading ? "Loading..." : ctaLabel}
      </Button>
    </Card>
  );
}

export function HelpWorkedExampleElement({
  title = "Here's one worked out",
  steps,
  result,
  ctaLabel = "Got it",
  loading = false,
  onAction,
}: HelpWorkedExampleProps) {
  return (
    <Card
      tone="surface"
      padding="none"
      role="status"
      aria-live="polite"
      data-testid="help-worked-example-card"
      className="paper-on-white p-5 md:p-7 space-y-5 shadow-[0_2px_0_var(--line)]"
    >
      <h2 className="font-display font-bold text-[24px] md:text-[26px] text-ink leading-[1.2]">
        {title}
      </h2>

      <ol className="space-y-3">
        {steps.map((st, idx) => (
          <li
            key={idx}
            className="flex items-start gap-3 rounded-[var(--radius-md)] border border-line bg-surface-2 px-4 py-3"
          >
            <span className="h-7 w-7 rounded-full bg-primary text-surface font-body font-bold text-[14px] tabular-nums flex items-center justify-center shrink-0">
              {idx + 1}
            </span>
            <div className="font-body text-[16px] md:text-[17px] text-ink leading-[1.45]">
              <RichTextViewer segments={st} />
            </div>
          </li>
        ))}
      </ol>

      <div
        data-testid="worked-example-result"
        className="rounded-[var(--radius-md)] bg-primary-soft border border-primary-tint px-4 py-3 font-body text-[17px] font-bold text-ink"
      >
        <RichTextViewer segments={result} />
      </div>

      <Button
        variant="primary"
        size="lg"
        onClick={onAction}
        disabled={loading}
        className="w-full md:w-auto"
      >
        {loading ? "Loading..." : ctaLabel}
      </Button>
    </Card>
  );
}

export function CardComebackElement({ comebackCard }: CardComebackProps) {
  const pastDotsCount = Math.max(1, comebackCard.pastAttemptIds.length);
  const presentDotsCount = Math.max(1, comebackCard.presentAttemptIds.length);
  const timelineAria = `${pastDotsCount} earlier tries, then ${presentDotsCount} solved on your own`;

  return (
    <Card
      tone="green"
      padding="md"
      data-testid="card-comeback"
      className="w-full text-left space-y-3"
    >
      <h2 className="font-display font-bold text-[22px] text-ink leading-[1.2]">
        That&apos;s a comeback!
      </h2>
      <p className="font-body text-[16px] leading-[1.45] text-text">{comebackCard.message.story}</p>

      <div role="img" aria-label={timelineAria} className="flex items-center gap-2 pt-1">
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
          {Array.from({ length: pastDotsCount }).map((_, idx) => (
            <span key={idx} className="h-3.5 w-3.5 rounded-full bg-orange" />
          ))}
        </div>
        <span
          aria-hidden="true"
          className="flex-1 border-t-2 border-dashed border-green-line min-w-[28px]"
        />
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
          {Array.from({ length: presentDotsCount }).map((_, idx) => (
            <SmallCheckDot key={idx} />
          ))}
        </div>
      </div>
    </Card>
  );
}

export function CelebrateLitUpElement({
  conceptId,
  previousStatus,
  newStatus,
  sparksAwarded,
  comebackCard,
  nextConceptId,
  nextConceptStatus = "not_assessed",
  onKeepGoing,
  onTakeBreak,
}: CelebrateLitUpProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [animatedSparks, setAnimatedSparks] = useState<number>(sparksAwarded);

  useEffect(() => {
    if (prefersReducedMotion || sparksAwarded <= 0) {
      return;
    }

    let frameId = 0;
    const durationMs = 600;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const ratio = Math.min(1, elapsed / durationMs);
      setAnimatedSparks(Math.round(ratio * sparksAwarded));
      if (ratio < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [prefersReducedMotion, sparksAwarded]);

  const displayedSparks = prefersReducedMotion ? sparksAwarded : animatedSparks;
  const studentTitle = getConceptStudentTitle(conceptId);
  const heading = newStatus === "retained" ? "Locked in!" : "You can do this now!";
  const breakdown = formatLitUpSparksBreakdown(sparksAwarded, newStatus);
  const nextTitle = nextConceptId ? getConceptStudentTitle(nextConceptId) : null;

  return (
    <div
      data-testid="celebrate-lit-up"
      role="status"
      aria-live="polite"
      className="min-h-screen bg-ground paper flex flex-col items-center pb-10"
    >
      {/* Hero top band with 40px bottom radius */}
      <section className="hero-card paper relative w-full overflow-hidden !rounded-none !rounded-b-[40px] border-b border-sky-lip/80 px-5 pt-10 pb-8 text-center">
        <Sprinkles animated={!prefersReducedMotion} />

        <div className="relative z-10 max-w-[540px] mx-auto flex flex-col items-center">
          <div className="flex items-center justify-center gap-4 mb-4">
            <div className="rounded-full bg-ring-outer p-2.5">
              <div className="rounded-full bg-ring-inner p-2.5">
                <div className="rounded-full bg-surface p-2.5 shadow-sm relative">
                  <StatusIcon
                    status={newStatus}
                    size={56}
                    aria-hidden
                    className={!prefersReducedMotion ? "lit-up-status-fill" : ""}
                  />
                  {!prefersReducedMotion && previousStatus !== newStatus ? (
                    <span className="sr-only">
                      Upgraded from {previousStatus} to {newStatus}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <Mascot mood="cheer" size={58} />
          </div>

          <h1 className="font-display font-extrabold text-[34px] text-ink leading-[1.1]">
            {heading}
          </h1>

          <p className="font-body text-[17px] text-text mt-2">
            {studentTitle} lit up on your GapMap.
          </p>

          <div
            data-testid="lit-up-sparks-pill"
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-surface border-2 border-honey-lip px-5 py-2 shadow-xs"
          >
            <SparksStar value={displayedSparks} />
            <span className="font-body text-[18px] font-bold text-honey-ink tabular-nums">
              +{displayedSparks} Sparks
            </span>
          </div>

          <p className="mt-1.5 font-body text-[13px] text-muted">{breakdown}</p>
        </div>
      </section>

      <div className="w-full max-w-[540px] px-4 mt-6 space-y-4">
        {comebackCard ? <CardComebackElement comebackCard={comebackCard} /> : null}

        {nextTitle ? (
          <Card tone="surface" padding="md" className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-body text-[13px] font-semibold text-muted">Up next</p>
              <p className="font-body text-[16px] font-bold text-ink truncate">{nextTitle}</p>
            </div>
            <StatusIcon status={nextConceptStatus} size={22} />
          </Card>
        ) : null}

        <div className="flex flex-col items-center gap-2 pt-2">
          <Button
            variant="primary"
            size="lg"
            onClick={onKeepGoing}
            data-testid="lit-up-keep-going-btn"
            className="w-full"
          >
            Keep going
          </Button>
          <Button variant="text" size="md" onClick={onTakeBreak}>
            Take a break
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SummarySessionElement({
  itemsDone,
  changedSkills,
  sparksEarned,
  nextConceptId,
  nextConceptStatus = "not_assessed",
  note,
  onBackHome,
}: SummarySessionProps) {
  const nextTitle = nextConceptId ? getConceptStudentTitle(nextConceptId) : null;
  const encouragement = formatSummaryEncouragement(note);

  return (
    <Card
      tone="surface"
      padding="lg"
      role="status"
      aria-live="polite"
      data-testid="summary-session"
      className="w-full max-w-[560px] mx-auto space-y-5 shadow-[0_2px_0_var(--line)]"
    >
      <div className="text-center space-y-2">
        <div className="mx-auto w-20 h-20 rounded-full bg-tangerine-soft flex items-center justify-center">
          <Mascot mood="cheer" size={64} />
        </div>
        <h1 className="font-display font-bold text-[28px] md:text-[32px] text-ink leading-[1.15]">
          Nice work today!
        </h1>
        <p className="font-body text-[16px] text-text leading-[1.45]">{encouragement}</p>
      </div>

      {/* Three stat tiles — no score out of total, no time spent */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[var(--radius-md)] border border-line bg-surface-2 p-3 text-center">
          <p className="font-body font-extrabold text-[24px] text-ink tabular-nums leading-tight">
            {itemsDone}
          </p>
          <p className="font-body text-[13px] font-semibold text-muted mt-0.5">Questions done</p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-line bg-surface-2 p-3 text-center">
          <p className="font-body font-extrabold text-[24px] text-ink tabular-nums leading-tight">
            {changedSkills.length}
          </p>
          <p className="font-body text-[13px] font-semibold text-muted mt-0.5">Skills moved</p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-honey-lip bg-honey-soft p-3 text-center flex flex-col items-center justify-center">
          <SparksStar value={sparksEarned} />
          <p className="font-body text-[13px] font-semibold text-honey-ink mt-0.5">Sparks earned</p>
        </div>
      </div>

      {changedSkills.length > 0 ? (
        <div className="space-y-2">
          <p className="font-body text-[13px] font-semibold text-muted">Skills practiced</p>
          <div className="flex flex-wrap gap-2">
            {changedSkills.map((sk) => (
              <div
                key={sk.conceptId}
                className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-line bg-surface px-3 py-1.5"
              >
                <StatusIcon status={sk.status} size={18} />
                <span className="font-body text-[14px] font-semibold text-ink">
                  {getConceptStudentTitle(sk.conceptId)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {nextTitle ? (
        <div className="rounded-[var(--radius-md)] border border-line bg-surface-2 px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-body text-[13px] font-semibold text-muted">Suggested next</p>
            <p className="font-body text-[15px] font-bold text-ink truncate">{nextTitle}</p>
          </div>
          <StatusIcon status={nextConceptStatus} size={20} />
        </div>
      ) : null}

      <Button variant="primary" size="lg" onClick={onBackHome} className="w-full">
        Back to Home
      </Button>
    </Card>
  );
}

export function FeedbackBossResultElement({ hit, onNext }: FeedbackBossResultProps) {
  return (
    <div
      data-testid="boss-inline-result"
      role="status"
      aria-live="polite"
      className={`rounded-[var(--radius-md)] border px-4 py-3 flex items-center justify-between gap-3 ${
        hit
          ? "bg-green-soft border-green-line text-green-ink"
          : "bg-feedback-bg border-feedback-line text-orange-ink"
      }`}
    >
      <div className="flex items-center gap-2.5">
        {hit ? (
          <GreenCheckCircleIcon size={20} />
        ) : (
          <span className="h-3.5 w-3.5 rounded-full bg-orange shrink-0" aria-hidden="true" />
        )}
        <p className="font-body text-[16px] font-bold leading-none">{hit ? "Hit!" : "Not yet"}</p>
      </div>
      <Button
        variant="text"
        size="md"
        onClick={onNext}
        data-testid="boss-next-btn"
        className="!min-h-[44px] text-ink"
      >
        Next
      </Button>
    </div>
  );
}

export function SummaryBossElement({
  chapterId,
  bossName,
  defeated,
  sparksEarned,
  weakConcepts,
  onBackToPlay,
  onPractiseConcept,
}: SummaryBossProps) {
  if (defeated) {
    return (
      <Card
        tone="surface"
        padding="lg"
        role="status"
        aria-live="polite"
        data-testid="summary-boss-defeated"
        className="w-full max-w-[540px] mx-auto text-center space-y-5 shadow-[0_2px_0_var(--line)]"
      >
        <div className="flex items-center justify-center gap-4">
          <BossCharacter character={chapterId} size={64} defeated />
          <Mascot mood="cheer" size={72} />
        </div>

        <h1 className="font-display font-bold text-[28px] md:text-[32px] text-ink leading-[1.15]">
          You beat {bossName}!
        </h1>

        <div className="flex justify-center">
          <span
            data-testid="boss-sparks-pill"
            className="inline-flex items-center gap-2 rounded-full bg-honey-soft border-2 border-honey-lip px-5 py-2 font-body text-[18px] font-bold text-honey-ink tabular-nums"
          >
            <SparkIcon size={16} />
            <span>+{sparksEarned} Sparks</span>
          </span>
        </div>

        <Button variant="primary" size="lg" onClick={onBackToPlay} className="w-full">
          Back to Play
        </Button>
      </Card>
    );
  }

  const twoWeak = weakConcepts.slice(0, 2);
  const firstWeak = twoWeak[0];
  const firstTitle = firstWeak ? getConceptStudentTitle(firstWeak.conceptId) : null;

  return (
    <Card
      tone="surface"
      padding="lg"
      role="status"
      aria-live="polite"
      data-testid="summary-boss-retreated"
      className="w-full max-w-[540px] mx-auto text-center space-y-5 shadow-[0_2px_0_var(--line)]"
    >
      <div className="flex items-center justify-center">
        <Mascot mood="happy" size={72} />
      </div>

      <div className="space-y-2">
        <h1 className="font-display font-bold text-[24px] md:text-[28px] text-ink leading-[1.2]">
          Good try! Practise these two, then come back:
        </h1>
      </div>

      {twoWeak.length > 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {twoWeak.map((item) => (
            <StatusChip
              key={item.conceptId}
              status={item.status}
              label={getConceptStudentTitle(item.conceptId)}
            />
          ))}
        </div>
      ) : null}

      <div className="flex flex-col items-center gap-2 pt-1">
        {firstWeak && firstTitle ? (
          <Button
            variant="primary"
            size="lg"
            onClick={() => onPractiseConcept(firstWeak.conceptId)}
            className="w-full"
          >
            Practise {firstTitle}
          </Button>
        ) : (
          <Button variant="primary" size="lg" onClick={onBackToPlay} className="w-full">
            Back to Play
          </Button>
        )}
        <Button variant="text" size="md" onClick={onBackToPlay}>
          Back to Play
        </Button>
      </div>
    </Card>
  );
}

export const SESSION_ELEMENT_REGISTRY = {
  "feedback.not_yet": FeedbackNotYetElement,
  "feedback.not_simplified": FeedbackNotSimplifiedElement,
  "feedback.clarify": FeedbackClarifyElement,
  "feedback.correct": FeedbackCorrectElement,
  "feedback.escalate": FeedbackEscalateElement,
  "feedback.boss_result": FeedbackBossResultElement,
  "help.explanation": HelpExplanationElement,
  "help.worked_example": HelpWorkedExampleElement,
  "celebrate.lit_up": CelebrateLitUpElement,
  "card.comeback": CardComebackElement,
  "summary.session": SummarySessionElement,
  "summary.boss": SummaryBossElement,
} as const;

export function SessionElementRenderer({ block }: { block: SessionSlotBlock }) {
  switch (block.type) {
    case "feedback.not_yet":
      return (
        <FeedbackNotYetElement {...(block.props as SessionBlockPropsMap["feedback.not_yet"])} />
      );
    case "feedback.not_simplified":
      return (
        <FeedbackNotSimplifiedElement
          {...(block.props as SessionBlockPropsMap["feedback.not_simplified"])}
        />
      );
    case "feedback.clarify":
      return <FeedbackClarifyElement />;
    case "feedback.correct":
      return (
        <FeedbackCorrectElement {...(block.props as SessionBlockPropsMap["feedback.correct"])} />
      );
    case "feedback.escalate":
      return (
        <FeedbackEscalateElement {...(block.props as SessionBlockPropsMap["feedback.escalate"])} />
      );
    case "feedback.boss_result":
      return (
        <FeedbackBossResultElement
          {...(block.props as SessionBlockPropsMap["feedback.boss_result"])}
        />
      );
    case "help.explanation":
      return (
        <HelpExplanationElement {...(block.props as SessionBlockPropsMap["help.explanation"])} />
      );
    case "help.worked_example":
      return (
        <HelpWorkedExampleElement
          {...(block.props as SessionBlockPropsMap["help.worked_example"])}
        />
      );
    case "celebrate.lit_up":
      return (
        <CelebrateLitUpElement {...(block.props as SessionBlockPropsMap["celebrate.lit_up"])} />
      );
    case "card.comeback":
      return <CardComebackElement {...(block.props as SessionBlockPropsMap["card.comeback"])} />;
    case "summary.session":
      return (
        <SummarySessionElement {...(block.props as SessionBlockPropsMap["summary.session"])} />
      );
    case "summary.boss":
      return <SummaryBossElement {...(block.props as SessionBlockPropsMap["summary.boss"])} />;
  }
}
