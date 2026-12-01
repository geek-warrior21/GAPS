"use client";

import React, { useState } from "react";
import type { RichTextDto, VisualSpecDto } from "@gaps/contracts";
import type {
  ExplainCardProps,
  ExplainRefutationProps,
  ExplainRephraseProps,
  HintCardProps,
  WorkedExampleStepperProps,
} from "@gaps/registry";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { ScreenRenderContext } from "../types";
import { VisualInline } from "./VisualInline";

export interface ExplainContent {
  readonly title?: string;
  readonly body?: RichTextDto;
  readonly visual?: VisualSpecDto;
  readonly ctaLabel?: string;
  readonly source?: "authored" | "ai";
}

export function ExplainCardScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<ExplainCardProps, ExplainContent>) {
  const showVisual = props.withVisual !== false && Boolean(content?.visual);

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
        {content?.title ?? "Another way to see it"}
      </h2>

      {showVisual && content?.visual ? (
        <div>
          <VisualInline visual={content.visual} />
        </div>
      ) : null}

      {content?.body ? (
        <div
          className={`font-body text-text leading-[1.45] ${
            props.length === "short" ? "text-[16px]" : "text-[17px] md:text-[18px]"
          }`}
        >
          <RichTextViewer segments={content.body} />
        </div>
      ) : null}

      {callbacks?.onContinue ? (
        <Button
          variant="primary"
          size="lg"
          onClick={callbacks.onContinue}
          disabled={callbacks.loading}
          className="w-full md:w-auto"
        >
          {callbacks.loading ? "Loading..." : (content?.ctaLabel ?? "Try it myself")}
        </Button>
      ) : null}
    </Card>
  );
}

export function ExplainRephraseScreen({
  content,
  callbacks,
}: ScreenRenderContext<ExplainRephraseProps, ExplainContent>) {
  return (
    <Card
      tone="surface"
      padding="md"
      role="status"
      aria-live="polite"
      data-testid="screen-explain-rephrase"
      className="space-y-4 border-primary-tint"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display font-bold text-[22px] text-ink leading-[1.2]">
          {content?.title ?? "Said another way"}
        </h2>
        {content?.source === "ai" ? (
          <span className="inline-flex items-center rounded-full bg-primary-soft border border-primary-tint px-3 py-0.5 font-body text-[12px] font-bold text-primary-deep">
            AI-adapted note
          </span>
        ) : null}
      </div>

      {content?.body ? (
        <div className="font-body text-[17px] text-text leading-[1.45]">
          <RichTextViewer segments={content.body} />
        </div>
      ) : null}

      {callbacks?.onContinue ? (
        <Button variant="primary" size="md" onClick={callbacks.onContinue}>
          {content?.ctaLabel ?? "Got it"}
        </Button>
      ) : null}
    </Card>
  );
}

export interface ExplainRefutationContent {
  readonly temptingIdea?: string;
  readonly whyItSlips?: string;
  readonly trueIdea?: string;
  readonly ctaLabel?: string;
}

export function ExplainRefutationScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<ExplainRefutationProps, ExplainRefutationContent>) {
  return (
    <Card
      tone="feedback"
      padding="md"
      role="status"
      aria-live="polite"
      data-testid="screen-explain-refutation"
      className="space-y-3"
    >
      <h2 className="font-display font-bold text-[20px] text-ink">A common mix-up</h2>
      {content?.temptingIdea ? (
        <p className="font-body text-[15px] text-ink">
          <span className="font-bold">Easy to think: </span>
          {content.temptingIdea}
        </p>
      ) : null}
      {props.showCounterexample !== false && content?.whyItSlips ? (
        <p className="font-body text-[15px] text-text">{content.whyItSlips}</p>
      ) : null}
      {content?.trueIdea ? (
        <div className="rounded-[var(--radius-sm)] bg-surface border border-line px-3.5 py-2.5">
          <p className="font-body text-[15px] font-bold text-ink">{content.trueIdea}</p>
        </div>
      ) : null}
      {callbacks?.onTryAgain || callbacks?.onContinue ? (
        <Button variant="primary" size="md" onClick={callbacks.onTryAgain ?? callbacks.onContinue}>
          {content?.ctaLabel ?? "Try again"}
        </Button>
      ) : null}
    </Card>
  );
}

export interface HintCardContent {
  readonly rung?: number;
  readonly title?: string;
  readonly segments?: RichTextDto;
  readonly visual?: VisualSpecDto;
}

export function HintCardScreen({
  props,
  content,
}: ScreenRenderContext<HintCardProps, HintCardContent>) {
  const showVisual = Boolean(props.withVisual && content?.visual);

  return (
    <Card
      tone="surface"
      padding="md"
      role="status"
      aria-live="polite"
      data-testid="screen-hint-card"
      className="!p-4 shadow-[0_2px_0_var(--line)]"
    >
      <p className="font-body text-[14px] font-bold text-primary-deep mb-1.5">
        {content?.title ?? (content?.rung ? `Hint ${content.rung}` : "Hint")}
      </p>
      {content?.segments ? (
        <div className="font-body text-[15px] text-ink leading-[1.45]">
          <RichTextViewer segments={content.segments} />
        </div>
      ) : null}
      {showVisual && content?.visual ? (
        <div className="mt-2.5 rounded-[var(--radius-sm)] bg-surface border border-line p-3">
          <VisualInline visual={content.visual} compactBar />
        </div>
      ) : null}
    </Card>
  );
}

export interface WorkedExampleContent {
  readonly title?: string;
  readonly steps?: readonly RichTextDto[];
  readonly result?: RichTextDto;
  readonly visual?: VisualSpecDto;
  readonly selfExplainPrompt?: string;
  readonly selfExplainChoices?: readonly string[];
  readonly ctaLabel?: string;
}

export function WorkedExampleStepperScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<WorkedExampleStepperProps, WorkedExampleContent>) {
  const steps = content?.steps ?? [];
  const isStepwise = props.reveal === "stepwise";
  const [revealedCount, setRevealedCount] = useState(
    isStepwise ? Math.min(1, steps.length) : steps.length,
  );
  const [selectedReason, setSelectedReason] = useState<string | null>(null);

  const shownSteps = isStepwise ? steps.slice(0, Math.max(1, revealedCount)) : steps;
  const allShown = revealedCount >= steps.length || !isStepwise;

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
        {content?.title ?? "Here's one worked out"}
      </h2>

      {props.withVisual && content?.visual ? (
        <div className="rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3">
          <VisualInline visual={content.visual} />
        </div>
      ) : null}

      <ol className="space-y-3">
        {shownSteps.map((st, idx) => (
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

      {isStepwise && !allShown ? (
        <Button
          variant="quiet"
          size="md"
          onClick={() => setRevealedCount((n) => Math.min(steps.length, n + 1))}
          data-testid="worked-example-next-step-btn"
        >
          Show next step
        </Button>
      ) : null}

      {allShown && content?.result ? (
        <div
          data-testid="worked-example-result"
          className="rounded-[var(--radius-md)] bg-primary-soft border border-primary-tint px-4 py-3 font-body text-[17px] font-bold text-ink"
        >
          <RichTextViewer segments={content.result} />
        </div>
      ) : null}

      {props.selfExplain && allShown && content?.selfExplainPrompt ? (
        <div className="rounded-[var(--radius-md)] border border-line bg-surface-2 p-4 space-y-2.5">
          <p className="font-body text-[15px] font-bold text-ink">{content.selfExplainPrompt}</p>
          <div className="flex flex-col gap-2">
            {(content.selfExplainChoices ?? []).map((choice) => {
              const active = selectedReason === choice;
              return (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedReason(choice)}
                  className={`min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3.5 py-2 font-body text-[14px] font-semibold transition-colors ui-focus-ring cursor-pointer ${
                    active
                      ? "border-primary bg-primary-soft text-primary-deep"
                      : "border-line bg-surface text-text hover:bg-surface-2"
                  }`}
                >
                  {choice}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {callbacks?.onContinue ? (
        <Button
          variant="primary"
          size="lg"
          onClick={callbacks.onContinue}
          disabled={callbacks.loading}
          className="w-full md:w-auto"
        >
          {callbacks.loading ? "Loading..." : (content?.ctaLabel ?? "Got it")}
        </Button>
      ) : null}
    </Card>
  );
}
