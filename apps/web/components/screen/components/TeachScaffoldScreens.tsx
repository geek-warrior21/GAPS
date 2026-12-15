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
import methodMessages from "@/messages/groups/method.json";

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

export interface WorkedExampleInteractiveStep {
  readonly id?: string;
  readonly text: string;
  readonly blank?: boolean;
  readonly prompt?: string;
}

export type WorkedExampleStepInput = RichTextDto | WorkedExampleInteractiveStep;

export interface WorkedExampleContent {
  readonly title?: string;
  readonly steps?: readonly WorkedExampleStepInput[];
  readonly result?: RichTextDto;
  readonly visual?: VisualSpecDto;
  readonly selfExplainPrompt?: string;
  readonly selfExplainChoices?: readonly string[];
  readonly choices?: readonly { readonly id: string; readonly label: string }[];
  readonly allowPeek?: boolean;
  readonly peekModelSteps?: readonly string[];
  readonly ctaLabel?: string;
}

function isRichTextStep(step: WorkedExampleStepInput): step is RichTextDto {
  return Array.isArray(step);
}

export function WorkedExampleStepperScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<WorkedExampleStepperProps, WorkedExampleContent>) {
  const mode = props.mode ?? "show";
  const steps = content?.steps ?? [];
  const isStepwise = mode === "show" && props.reveal === "stepwise";
  const [revealedCount, setRevealedCount] = useState(
    isStepwise ? Math.min(1, steps.length) : steps.length,
  );
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [blankValues, setBlankValues] = useState<Record<string, string>>({});
  const [orderIds, setOrderIds] = useState<readonly string[]>(() =>
    steps.map((st, i) => (!isRichTextStep(st) && st.id ? st.id : `s${i + 1}`)),
  );
  const [peeked, setPeeked] = useState(false);

  const shownSteps = isStepwise ? steps.slice(0, Math.max(1, revealedCount)) : steps;
  const allShown = revealedCount >= steps.length || !isStepwise;
  const allowPeek = Boolean(props.allowPeek || content?.allowPeek);

  const emitAnswer = (raw: string) => {
    callbacks?.onAnswerChange?.(raw);
  };

  const handleBlankChange = (stepKey: string, val: string) => {
    const next = { ...blankValues, [stepKey]: val };
    setBlankValues(next);
    const blankKeys = steps
      .map((st, idx) => (!isRichTextStep(st) && st.blank ? (st.id ?? `s${idx + 1}`) : null))
      .filter((k): k is string => k !== null);
    if (blankKeys.length <= 1) {
      emitAnswer(val);
    } else {
      emitAnswer(JSON.stringify(blankKeys.map((k) => next[k] ?? "")));
    }
  };

  const moveOrder = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= orderIds.length) return;
    const next = [...orderIds];
    const current = next[index];
    const swapped = next[target];
    if (current === undefined || swapped === undefined) return;
    next[index] = swapped;
    next[target] = current;
    setOrderIds(next);
    emitAnswer(JSON.stringify(next));
  };

  const handlePeek = () => {
    setPeeked(true);
    callbacks?.onWorkedExample?.();
  };

  const orderedEntries =
    mode === "order_steps"
      ? orderIds.map((id) => {
          const idx = steps.findIndex(
            (st, i) => (!isRichTextStep(st) && st.id ? st.id : `s${i + 1}`) === id,
          );
          return { id, step: idx >= 0 ? steps[idx] : undefined };
        })
      : [];

  return (
    <Card
      tone="surface"
      padding="none"
      role="status"
      aria-live="polite"
      data-testid="help-worked-example-card"
      data-mode={mode}
      className="paper-on-white p-5 md:p-7 space-y-5 shadow-[0_2px_0_var(--line)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-display font-bold text-[24px] md:text-[26px] text-ink leading-[1.2]">
          {content?.title ?? "Here's one worked out"}
        </h2>
        {allowPeek ? (
          <Button
            variant="quiet"
            size="md"
            onClick={handlePeek}
            disabled={callbacks?.loadingHelp}
            data-testid="worked-example-peek-btn"
            className="min-h-[44px]"
          >
            {methodMessages.peekAtModel}
          </Button>
        ) : null}
      </div>

      {allowPeek && peeked ? (
        <div
          data-testid="worked-example-peek-panel"
          className="rounded-[var(--radius-md)] border border-primary-tint bg-primary-soft p-3.5 space-y-2"
        >
          <p className="font-body text-[13px] font-bold text-primary-deep">
            {methodMessages.peekCountsAsHelp}
          </p>
          {content?.peekModelSteps && content.peekModelSteps.length > 0 ? (
            <ol className="list-decimal list-inside space-y-1 font-body text-[15px] text-ink">
              {content.peekModelSteps.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          ) : (
            <p className="font-body text-[14px] text-text">{methodMessages.modelHidden}</p>
          )}
        </div>
      ) : null}

      {props.withVisual && content?.visual ? (
        <div className="rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3">
          <VisualInline visual={content.visual} />
        </div>
      ) : null}

      {mode === "order_steps" ? (
        <ol className="space-y-2.5" data-testid="worked-example-order-list">
          {orderedEntries.map((entry, idx) => {
            const label = entry.step && !isRichTextStep(entry.step) ? entry.step.text : "";
            return (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-line bg-surface-2 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-7 w-7 rounded-full bg-primary text-surface font-body font-bold text-[14px] tabular-nums flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-body text-[16px] text-ink leading-[1.4]">{label}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0 || callbacks?.disabled}
                    aria-label={`${methodMessages.moveUp}: ${label}`}
                    onClick={() => moveOrder(idx, -1)}
                    className="min-h-[44px] min-w-[44px] px-2 rounded-[var(--radius-sm)] border border-line bg-surface font-body text-[12px] font-bold text-ink disabled:opacity-40 ui-focus-ring cursor-pointer motion-reduce:transition-none"
                  >
                    {methodMessages.moveUp}
                  </button>
                  <button
                    type="button"
                    disabled={idx === orderedEntries.length - 1 || callbacks?.disabled}
                    aria-label={`${methodMessages.moveDown}: ${label}`}
                    onClick={() => moveOrder(idx, 1)}
                    className="min-h-[44px] min-w-[44px] px-2 rounded-[var(--radius-sm)] border border-line bg-surface font-body text-[12px] font-bold text-ink disabled:opacity-40 ui-focus-ring cursor-pointer motion-reduce:transition-none"
                  >
                    {methodMessages.moveDown}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <ol className="space-y-3">
          {shownSteps.map((st, idx) => {
            const stepId = !isRichTextStep(st) && st.id ? st.id : `s${idx + 1}`;
            const isBlank =
              (mode === "fill_step" || mode === "fade_complete") &&
              !isRichTextStep(st) &&
              Boolean(st.blank);
            const isErrorSpot = mode === "error_spot";
            const isPicked = selectedStepId === stepId;

            if (isErrorSpot) {
              return (
                <li key={stepId}>
                  <button
                    type="button"
                    aria-pressed={isPicked}
                    disabled={callbacks?.disabled}
                    data-testid={`worked-step-spot-${stepId}`}
                    onClick={() => {
                      setSelectedStepId(stepId);
                      emitAnswer(stepId);
                    }}
                    className={`w-full min-h-[44px] flex items-start gap-3 text-left rounded-[var(--radius-md)] border px-4 py-3 transition-colors ui-focus-ring cursor-pointer motion-reduce:transition-none ${
                      isPicked
                        ? "border-primary bg-primary-soft text-primary-deep"
                        : "border-line bg-surface-2 text-ink hover:bg-surface"
                    }`}
                  >
                    <span className="h-7 w-7 rounded-full bg-primary text-surface font-body font-bold text-[14px] tabular-nums flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="font-body text-[16px] md:text-[17px] leading-[1.45]">
                      {isRichTextStep(st) ? <RichTextViewer segments={st} /> : st.text}
                    </div>
                  </button>
                </li>
              );
            }

            return (
              <li
                key={stepId}
                className="flex items-start gap-3 rounded-[var(--radius-md)] border border-line bg-surface-2 px-4 py-3"
              >
                <span className="h-7 w-7 rounded-full bg-primary text-surface font-body font-bold text-[14px] tabular-nums flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-2 font-body text-[16px] md:text-[17px] text-ink leading-[1.45]">
                  {isRichTextStep(st) ? (
                    <RichTextViewer segments={st} />
                  ) : (
                    <>
                      {st.text ? <p>{st.text}</p> : null}
                      {isBlank ? (
                        <input
                          type="text"
                          value={blankValues[stepId] ?? ""}
                          disabled={callbacks?.disabled}
                          onChange={(e) => handleBlankChange(stepId, e.target.value)}
                          placeholder={st.prompt ?? methodMessages.stepBlankPlaceholder}
                          aria-label={st.prompt ?? methodMessages.stepBlankPlaceholder}
                          data-testid={`worked-step-blank-${stepId}`}
                          className="w-full min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface px-3.5 py-2 font-body text-[16px] text-ink ui-focus-ring"
                        />
                      ) : null}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {mode === "pick_reason" && content?.choices && content.choices.length > 0 ? (
        <div
          role="radiogroup"
          aria-label={methodMessages.chooseReason}
          className="flex flex-col gap-2"
          data-testid="worked-example-reason-choices"
        >
          {content.choices.map((ch) => {
            const active = selectedReason === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={callbacks?.disabled}
                onClick={() => {
                  setSelectedReason(ch.id);
                  emitAnswer(ch.id);
                }}
                className={`min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3.5 py-2.5 font-body text-[15px] font-semibold transition-colors ui-focus-ring cursor-pointer motion-reduce:transition-none ${
                  active
                    ? "border-primary bg-primary-soft text-primary-deep"
                    : "border-line bg-surface text-text hover:bg-surface-2"
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </div>
      ) : null}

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
