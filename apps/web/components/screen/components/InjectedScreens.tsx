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
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import { SparkIcon } from "@/components/ui/SparksStar";
import type { ScreenRenderContext } from "../types";
import { VisualInline } from "./VisualInline";
import messages from "@/messages/en.json";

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
          <svg
            width="22"
            height="22"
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
        {data.message ?? "I couldn't read that. Try a simple number or expression."}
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
          {data.message ??
            "This one's tricky. Let's try an easier one, and I'll let your teacher know you might like some help."}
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
            <h2 className="font-display font-bold text-[22px] leading-[1.2] text-ink">
              {data.heading ?? "Not yet. Here's a hint."}
            </h2>
            {data.richMessage ? (
              <div className="font-body text-[17px] leading-[1.45] text-text">
                <RichTextViewer segments={data.richMessage} />
              </div>
            ) : (
              <p className="font-body text-[17px] leading-[1.45] text-text">
                {data.message ?? "Take another look and give it another try."}
              </p>
            )}
          </div>
        </div>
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
          <p className="font-body text-[15px] font-bold text-ink">Your answer</p>
          <span className="font-body font-bold text-[18px] text-ink tabular-nums">
            {data.previousAnswer}
          </span>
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
              Show another hint
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export interface ProgressDotsContent {
  readonly current?: number;
  readonly total?: number;
  readonly bossHp?: number;
  readonly title?: string;
}

export function ProgressDotsScreen({
  props,
  content,
}: ScreenRenderContext<ProgressDotsProps, ProgressDotsContent>) {
  const current = Math.max(0, content?.current ?? 1);
  const total = Math.max(1, content?.total ?? 6);
  const title = content?.title;

  if (props.mode === "boss_hp") {
    const bossHp = content?.bossHp ?? total;
    const pct = Math.max(0, Math.min(100, Math.round((bossHp / total) * 100)));
    return (
      <div
        data-testid="screen-progress-boss-hp"
        className="w-full rounded-[var(--radius-md)] border border-line bg-surface px-4 py-3 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-body text-[14px] font-bold text-ink">{title ?? "Challenge"}</span>
          <span className="font-body text-[13px] font-semibold text-muted tabular-nums">
            {bossHp} of {total} left
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-surface-2 overflow-hidden">
          <div className="h-full rounded-full bg-orange" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="screen-progress-dots"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-line bg-surface px-4 py-2.5"
    >
      {title ? <span className="font-body text-[14px] font-bold text-ink">{title}</span> : null}
      <div
        className="flex items-center gap-1.5"
        role="img"
        aria-label={`Step ${current} of ${total}`}
      >
        {Array.from({ length: total }).map((_, idx) => (
          <span
            key={idx}
            className={`h-2.5 rounded-full ${
              idx < current
                ? "w-5 bg-primary"
                : idx === current
                  ? "w-3 bg-primary-tint"
                  : "w-2.5 bg-line"
            }`}
          />
        ))}
      </div>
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
