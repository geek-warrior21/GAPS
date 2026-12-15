"use client";

import React, { useState } from "react";
import type { RichTextDto, VisualSpecDto } from "@gaps/contracts";
import type {
  ButtonDisputeProps,
  FeedbackPanelProps,
  LabelAiMadeProps,
  ProgressDotsProps,
} from "@gaps/registry";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { BossCharacter } from "@/components/play/BossCharacter";
import {
  getHintButtonLabel,
  getMisconceptionFeedback,
  normalizeNotYetBodyText,
  parseFractionDisplayParts,
} from "@/components/session/item-helpers";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Frac } from "@/components/ui/Frac";
import { Mascot } from "@/components/ui/Mascot";
import { SparkIcon } from "@/components/ui/SparksStar";
import type { ScreenRenderContext } from "../types";
import { VisualInline } from "./VisualInline";
import screenMessages from "@/messages/groups/screen.json";
import methodMessages from "@/messages/groups/method.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { screen: screenMessages, method: methodMessages };

export interface FeedbackRefutation {
  readonly expect: string;
  readonly actually: string;
  readonly because: string;
}

export interface FeedbackContrast {
  readonly wrong: string;
  readonly right: string;
}

export interface FeedbackPanelContent {
  readonly variant:
    "correct" | "not_yet" | "not_simplified" | "clarify" | "escalate" | "boss_result";
  readonly assisted?: boolean;
  readonly sparksAwarded?: number;
  readonly heading?: string;
  readonly message?: string;
  readonly richMessage?: RichTextDto;
  readonly previousAnswer?: string;
  readonly hintRungUsed?: number;
  readonly visual?: VisualSpecDto;
  readonly caption?: string;
  readonly hit?: boolean;
  /** not_yet: misconception the server detected; its feedback line replaces the hint. */
  readonly misconceptionId?: string | null;
  /** not_yet: hint already earned for this item. */
  readonly hintSegments?: RichTextDto;
  /** not_yet: help fetched from the not-yet panel itself. */
  readonly inlineHelpText?: RichTextDto | null;
  /** not_yet (v2): structured misconception refutation (expect / actually / because). */
  readonly refutation?: FeedbackRefutation;
  /** not_yet (v2): side-by-side contrast (common slip vs better version). */
  readonly contrast?: FeedbackContrast;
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

function NotYetPanel({
  data,
  callbacks,
}: {
  readonly data: FeedbackPanelContent;
  readonly callbacks: ScreenRenderContext["callbacks"];
}) {
  const misconceptionFeedback = getMisconceptionFeedback(data.misconceptionId);
  const heading =
    data.heading ?? (misconceptionFeedback ? "Not yet. Look again." : "Not yet. Here's a hint.");
  const hintDisplaySegments =
    data.inlineHelpText && data.inlineHelpText.length > 0
      ? data.inlineHelpText
      : !misconceptionFeedback && data.hintSegments && data.hintSegments.length > 0
        ? data.hintSegments
        : null;
  const fallbackMessage = data.richMessage;
  const fracParts = data.previousAnswer ? parseFractionDisplayParts(data.previousAnswer) : null;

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
                  data.message || "Take another look and give it another try.",
                )}
              </p>
            )}
          </div>
        </div>

        {data.refutation ? (
          <div
            data-testid="feedback-refutation"
            className="mt-3 rounded-[16px] bg-surface border border-line p-3.5 space-y-2"
          >
            <p className="font-body text-[14px] text-text">
              <span className="font-bold text-ink">{messages.method.refutationExpect}: </span>
              {data.refutation.expect}
            </p>
            <p className="font-body text-[14px] text-text">
              <span className="font-bold text-ink">{messages.method.refutationActually}: </span>
              {data.refutation.actually}
            </p>
            <p className="font-body text-[14px] text-text">
              <span className="font-bold text-ink">{messages.method.refutationBecause}: </span>
              {data.refutation.because}
            </p>
          </div>
        ) : null}

        {data.contrast ? (
          <div
            data-testid="feedback-contrast"
            className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5"
          >
            <div className="rounded-[14px] bg-surface border border-feedback-line p-3 space-y-1">
              <p className="font-body text-[12px] font-bold uppercase tracking-wide text-orange-ink">
                {messages.method.contrastCommonSlip}
              </p>
              <p className="font-body text-[14px] text-ink leading-[1.4]">{data.contrast.wrong}</p>
            </div>
            <div className="rounded-[14px] bg-green-soft border border-green-line p-3 space-y-1">
              <p className="font-body text-[12px] font-bold uppercase tracking-wide text-green-ink">
                {messages.method.contrastBetterVersion}
              </p>
              <p className="font-body text-[14px] text-ink leading-[1.4]">{data.contrast.right}</p>
            </div>
          </div>
        ) : null}

        {data.visual ? (
          <div className="mt-3 rounded-[16px] bg-surface border border-line p-3 space-y-1.5">
            <VisualInline visual={data.visual} compactBar />
            {data.caption ? (
              <p className="font-body text-[13px] font-semibold text-muted leading-[1.35]">
                {data.caption}
              </p>
            ) : null}
          </div>
        ) : null}
      </Card>

      {data.previousAnswer ? (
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
              <span>{data.previousAnswer}</span>
            )}
          </div>
        </div>
      ) : null}

      {callbacks?.onTryAgain || callbacks?.onHint ? (
        <div className="flex flex-col md:flex-row gap-2.5">
          {callbacks.onTryAgain ? (
            <Button
              variant="primary"
              size="lg"
              onClick={callbacks.onTryAgain}
              data-testid="not-yet-try-again-btn"
              className="w-full md:w-auto"
            >
              Try again
            </Button>
          ) : null}
          {callbacks.onHint ? (
            <Button
              variant="quiet"
              size="md"
              onClick={callbacks.onHint}
              disabled={callbacks.loadingHelp}
              data-testid="not-yet-hint-btn"
              className="w-full md:w-auto"
            >
              {getHintButtonLabel(data.hintRungUsed ?? 0)}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function FeedbackPanelScreen({
  content,
  callbacks,
}: ScreenRenderContext<FeedbackPanelProps, FeedbackPanelContent>) {
  const data: FeedbackPanelContent = content ?? { variant: "correct" };

  if (data.variant === "correct") {
    const sparks = data.sparksAwarded ?? 0;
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
            {data.message ??
              (data.assisted
                ? "Got it. Now try one without help."
                : "Yes! You did that on your own.")}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {sparks > 0 ? (
            <span
              data-testid="correct-sparks-pill"
              className="inline-flex items-center gap-1 rounded-full bg-honey-soft border border-honey-lip px-3 py-1 font-body text-[14px] font-bold text-honey-ink tabular-nums"
            >
              <SparkIcon size={14} />
              <span>+{sparks}</span>
            </span>
          ) : null}
          {callbacks?.onContinue ? (
            <Button
              variant="text"
              size="md"
              onClick={callbacks.onContinue}
              data-testid="correct-next-btn"
              className="!min-h-[44px] text-green-ink hover:bg-green-line/30"
            >
              Next
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  if (data.variant === "not_simplified") {
    return (
      <div
        data-testid="feedback-not-simplified"
        role="status"
        aria-live="polite"
        className="rounded-[var(--radius-md)] bg-honey-soft border border-honey-lip px-4 py-3 font-body text-[15px] font-semibold text-honey-ink leading-[1.4]"
      >
        {data.message ?? "That's equal to the answer! Can you write it in simplest form?"}
      </div>
    );
  }

  if (data.variant === "clarify") {
    return (
      <div
        data-testid="feedback-clarify"
        role="status"
        aria-live="polite"
        className="rounded-[var(--radius-md)] bg-primary-soft border border-primary-tint px-4 py-3 font-body text-[15px] font-semibold text-ink leading-[1.45]"
      >
        {data.message ?? (
          <>
            I couldn&apos;t read that. Try a fraction like <Frac n={3} d={4} size="sm" /> or a mixed
            number like <span className="font-bold tabular-nums">2</span>
            <Frac n={1} d={3} size="sm" />.
          </>
        )}
      </div>
    );
  }
  if (data.variant === "boss_result") {
    const hit = Boolean(data.hit);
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
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              className="text-green-ink shrink-0"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" fill="currentColor" fillOpacity="0.16" />
              <path
                d="M7.5 12.5 10.5 15.5 16.5 9"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <span className="h-3.5 w-3.5 rounded-full bg-orange shrink-0" aria-hidden="true" />
          )}
          <p className="font-body text-[16px] font-bold leading-none">{hit ? "Hit!" : "Not yet"}</p>
        </div>
        {callbacks?.onContinue ? (
          <Button
            variant="text"
            size="md"
            onClick={callbacks.onContinue}
            data-testid="boss-next-btn"
            className="!min-h-[44px] text-ink"
          >
            Next
          </Button>
        ) : null}
      </div>
    );
  }

  if (data.variant === "escalate") {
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
          {/* The server picks the copy by context; with none, never promise a teacher. */}
          {data.message ?? messages.screen.escalateNoTeacher}
        </p>
        <div className="flex flex-col items-center gap-2">
          <Button
            variant="primary"
            size="lg"
            onClick={callbacks?.onTryEasier ?? callbacks?.onContinue}
            className="w-full md:w-auto min-w-[220px]"
          >
            Try an easier one
          </Button>
          {callbacks?.onTakeBreak ? (
            <Button variant="text" size="md" onClick={callbacks.onTakeBreak}>
              Take a break
            </Button>
          ) : null}
        </div>
      </Card>
    );
  }

  return <NotYetPanel data={data} callbacks={callbacks} />;
}

export interface ProgressDotsContent {
  /** 1-based number of the current step. */
  readonly current?: number;
  readonly total?: number;
  /** Boss hit points left, out of `bossTotal` (6 hits defeat a boss). */
  readonly bossHp?: number;
  readonly bossTotal?: number;
  readonly title?: string;
  readonly subtitle?: string | null;
  /** Boss art key (the unit's chapter) for the boss top bar. */
  readonly bossArtKey?: string;
}

function CloseXIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      className="h-5 w-5"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

/** The session top bar: exit, the concept or boss title, and step dots or boss HP. */
export function ProgressDotsScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<ProgressDotsProps, ProgressDotsContent>) {
  const isBoss = props.mode === "boss_hp";
  const total = Math.max(1, content?.total ?? 5);
  const activeIndex = Math.min(total - 1, Math.max(0, (content?.current ?? 1) - 1));
  const bossTotal = Math.max(1, content?.bossTotal ?? 6);
  const bossRemainingHp = Math.max(0, Math.min(bossTotal, content?.bossHp ?? bossTotal));
  const bossHpPct = Math.round((bossRemainingHp / bossTotal) * 100);
  const title = content?.title ?? "";
  const subtitle = content?.subtitle;

  return (
    <div
      role="region"
      aria-label="Session progress"
      className="grid grid-cols-[auto_1fr_auto] items-center gap-3 w-full max-w-[1160px] mx-auto px-4 md:px-6 pt-3 pb-2 shrink-0"
    >
      {callbacks?.onExit ? (
        <button
          type="button"
          onClick={callbacks.onExit}
          aria-label="Exit"
          data-testid="session-exit-btn"
          className="inline-flex h-[44px] min-w-[44px] items-center justify-center rounded-full border-2 border-line bg-surface px-0 md:px-3.5 text-ink hover:bg-surface-2 transition-colors cursor-pointer ui-focus-ring"
        >
          <CloseXIcon />
          <span className="hidden md:inline font-body text-[14px] font-bold ml-1.5">Exit</span>
        </button>
      ) : (
        <span aria-hidden="true" />
      )}

      {isBoss ? (
        <div className="min-w-0 flex items-center justify-center gap-2.5">
          <BossCharacter character={content?.bossArtKey ?? "boss"} size={40} />
          <div className="min-w-0">
            <p className="font-display font-bold text-[18px] text-ink truncate leading-[1.2]">
              {title}
            </p>
            <p className="font-body text-[11px] font-semibold text-muted leading-tight">
              {subtitle}
            </p>
          </div>
        </div>
      ) : (
        <div className="min-w-0 text-center">
          <p className="font-body text-[15px] font-semibold text-ink truncate leading-[1.3]">
            {title}
          </p>
          {subtitle ? (
            <p className="font-body text-[11px] font-semibold text-muted leading-tight">
              {subtitle}
            </p>
          ) : null}
        </div>
      )}

      {isBoss ? (
        <div
          role="img"
          aria-label={`Boss HP: ${bossRemainingHp} of ${bossTotal} left`}
          data-testid="boss-hp-bar"
          className="w-[100px] md:w-[144px] h-[12px] rounded-[var(--radius-xs)] bg-empty overflow-hidden shrink-0"
        >
          <div
            className="h-full bg-tangerine rounded-[var(--radius-xs)] transition-[width] duration-200"
            style={{ width: `${bossHpPct}%` }}
          />
        </div>
      ) : (
        <div
          role="img"
          aria-label={`Step ${activeIndex + 1} of ${total}`}
          className="flex items-center gap-1.5"
        >
          {Array.from({ length: total }).map((_, idx) => {
            const isDone = idx < activeIndex;
            const isCurrent = idx === activeIndex;
            return (
              <span
                key={idx}
                aria-hidden="true"
                className={`h-2 w-2 rounded-full transition-colors ${
                  isCurrent
                    ? "bg-honey shadow-[0_0_0_3px_var(--honey-soft)]"
                    : isDone
                      ? "bg-primary"
                      : "bg-empty"
                }`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface LabelAiMadeContent {
  readonly text?: string;
  readonly detail?: string;
}

export function LabelAiMadeScreen({
  props,
  content,
}: ScreenRenderContext<LabelAiMadeProps, LabelAiMadeContent>) {
  const badgeText = content?.text ?? (props.tier === "T2" ? "AI-adapted note" : "AI-created");

  return (
    <div
      data-testid="label-ai-made"
      className="inline-flex flex-wrap items-center gap-2 rounded-full bg-primary-soft border border-primary-tint px-3 py-1"
    >
      <span className="font-body text-[12px] font-bold text-primary-deep">{badgeText}</span>
      {content?.detail ? (
        <span className="font-body text-[12px] text-muted">{content.detail}</span>
      ) : null}
    </div>
  );
}

export interface ButtonDisputeContent {
  readonly itemInstanceId?: string;
  readonly note?: string;
}

export function ButtonDisputeScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<ButtonDisputeProps, ButtonDisputeContent>) {
  const [localSubmitted, setLocalSubmitted] = useState(Boolean(props.submitted));
  const [pickerOpen, setPickerOpen] = useState(false);

  const isSent = Boolean(props.submitted || localSubmitted);
  const itemInstanceId = content?.itemInstanceId ?? "";

  const handleChooseReason = (
    reason: "answer_looks_wrong" | "question_unclear" | "not_ok_for_me",
  ) => {
    setLocalSubmitted(true);
    setPickerOpen(false);
    if (itemInstanceId) {
      callbacks?.onDisputeItem?.(itemInstanceId, reason);
    }
  };

  if (isSent) {
    return (
      <p
        data-testid="dispute-submitted-note"
        role="status"
        className="font-body text-[13px] font-semibold text-muted"
      >
        {content?.note ?? messages.screen.disputeThanks}
      </p>
    );
  }

  return (
    <div className="space-y-2" data-testid="button-dispute-container">
      <Button
        variant="text"
        size="md"
        data-testid="button-dispute"
        onClick={() => setPickerOpen((prev) => !prev)}
        className="!text-[14px] !text-muted hover:!text-ink"
      >
        {messages.screen.disputeButton}
      </Button>
      {pickerOpen ? (
        <div
          role="group"
          aria-label={messages.screen.disputePickerLabel}
          className="flex flex-wrap gap-2 rounded-[var(--radius-md)] border border-line bg-surface-2 p-3"
        >
          <Button
            variant="quiet"
            size="md"
            onClick={() => handleChooseReason("answer_looks_wrong")}
          >
            {messages.screen.disputeReasonAnswer}
          </Button>
          <Button variant="quiet" size="md" onClick={() => handleChooseReason("question_unclear")}>
            {messages.screen.disputeReasonQuestion}
          </Button>
          <Button variant="quiet" size="md" onClick={() => handleChooseReason("not_ok_for_me")}>
            {messages.screen.disputeReasonNotOk}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
