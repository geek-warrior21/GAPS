"use client";

import React, { useState } from "react";
import type {
  BreakOfferProps,
  CelebrateMomentProps,
  NudgeToastProps,
  ReflectConfidenceProps,
  ReflectHelpedMostProps,
  SummaryCardProps,
} from "@gaps/registry";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import { SparksStar } from "@/components/ui/SparksStar";
import { Sprinkles } from "@/components/ui/Sprinkles";
import { StatusIcon, type StatusType } from "@/components/ui/StatusIcon";
import type { ScreenRenderContext } from "../types";

export interface ReflectConfidenceContent {
  readonly question?: string;
  readonly selectedValue?: "lost" | "getting_there" | "got_it";
}

const CONFIDENCE_OPTIONS: ReadonlyArray<{
  readonly id: "lost" | "getting_there" | "got_it";
  readonly label: string;
}> = [
  { id: "lost", label: "Still tricky" },
  { id: "getting_there", label: "Getting there" },
  { id: "got_it", label: "Clear to me" },
];

export function ReflectConfidenceScreen({
  content,
  callbacks,
}: ScreenRenderContext<ReflectConfidenceProps, ReflectConfidenceContent>) {
  const [selected, setSelected] = useState<string | undefined>(content?.selectedValue);

  return (
    <Card tone="surface" padding="md" data-testid="screen-reflect-confidence" className="space-y-3">
      <h2 className="font-display font-bold text-[20px] text-ink">
        {content?.question ?? "How clear does this idea feel right now?"}
      </h2>
      <div
        className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
        role="group"
        aria-label="Confidence choices"
      >
        {CONFIDENCE_OPTIONS.map((opt) => {
          const isChosen = selected === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isChosen}
              onClick={() => {
                setSelected(opt.id);
                callbacks?.onReflectConfidence?.(opt.id);
              }}
              className={`min-h-[48px] rounded-[var(--radius-md)] border-2 px-4 py-2 font-body text-[15px] font-bold transition-colors ui-focus-ring cursor-pointer ${
                isChosen
                  ? "border-primary bg-primary-soft text-primary-deep"
                  : "border-line bg-surface text-ink hover:bg-surface-2"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

export interface ReflectHelpedMostContent {
  readonly question?: string;
  readonly options?: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly selectedOptionId?: string;
}

export function ReflectHelpedMostScreen({
  content,
  callbacks,
}: ScreenRenderContext<ReflectHelpedMostProps, ReflectHelpedMostContent>) {
  const [selected, setSelected] = useState<string | undefined>(content?.selectedOptionId);
  const options = content?.options ?? [
    { id: "picture", label: "The picture" },
    { id: "hint", label: "The short hint" },
    { id: "example", label: "Worked example" },
  ];

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-reflect-helped-most"
      className="space-y-3"
    >
      <h2 className="font-display font-bold text-[20px] text-ink">
        {content?.question ?? "What helped you most today?"}
      </h2>
      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Helpful moves">
        {options.map((opt) => {
          const isChosen = selected === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isChosen}
              onClick={() => {
                setSelected(opt.id);
                callbacks?.onReflectHelpedMost?.(opt.id);
              }}
              className={`min-h-[44px] rounded-[var(--radius-md)] border-2 px-4 py-2 font-body text-[15px] font-semibold transition-colors ui-focus-ring cursor-pointer ${
                isChosen
                  ? "border-primary bg-primary-soft text-primary-deep"
                  : "border-line bg-surface text-ink hover:bg-surface-2"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

export interface CelebrateMomentContent {
  readonly sparksAwarded?: number;
  readonly skillTitle?: string;
}

export function CelebrateMomentScreen({
  props,
  content,
  callbacks,
  a11y,
}: ScreenRenderContext<CelebrateMomentProps, CelebrateMomentContent>) {
  // Reduced motion always forces static small variant (§A6 / §B5).
  const effectiveIntensity = a11y.reducedMotion ? "small" : props.intensity;

  return (
    <Card
      tone={effectiveIntensity === "big" ? "hero" : "green"}
      padding="md"
      role="status"
      aria-live="polite"
      data-testid={`screen-celebrate-${effectiveIntensity}`}
      className="relative overflow-hidden text-center space-y-3"
    >
      {effectiveIntensity === "big" ? <Sprinkles animated={!a11y.reducedMotion} /> : null}
      <div className="relative z-10 flex flex-col items-center gap-2">
        <Mascot mood="cheer" size={effectiveIntensity === "big" ? 64 : 48} />
        {content?.skillTitle ? (
          <p className="font-display font-bold text-[22px] text-ink">{content.skillTitle}</p>
        ) : null}
        <p className="font-body text-[16px] text-text">{props.line}</p>
        {typeof content?.sparksAwarded === "number" && content.sparksAwarded > 0 ? (
          <div className="inline-flex items-center gap-2 rounded-full bg-surface border border-honey-lip px-4 py-1.5">
            <SparksStar value={content.sparksAwarded} />
            <span className="font-body text-[15px] font-bold text-honey-ink tabular-nums">
              +{content.sparksAwarded} Sparks
            </span>
          </div>
        ) : null}
        {callbacks?.onContinue ? (
          <Button variant="primary" size="md" onClick={callbacks.onContinue}>
            Keep going
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

export function NudgeToastScreen({
  props,
  callbacks,
}: ScreenRenderContext<NudgeToastProps, unknown>) {
  return (
    <div
      data-testid="screen-nudge-toast"
      role="status"
      aria-live="polite"
      className="rounded-[var(--radius-md)] border border-sky-lip bg-sky/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
    >
      <p className="font-body text-[15px] font-semibold text-ink">{props.line}</p>
      {callbacks?.onHint ? (
        <Button variant="quiet" size="md" onClick={callbacks.onHint}>
          Show a hint
        </Button>
      ) : null}
    </div>
  );
}

export interface BreakOfferContent {
  readonly note?: string;
}

export function BreakOfferScreen({
  content,
  callbacks,
}: ScreenRenderContext<BreakOfferProps, BreakOfferContent>) {
  return (
    <Card tone="surface" padding="md" data-testid="screen-break-offer" className="space-y-4">
      <div className="flex items-start gap-3">
        <Mascot mood="happy" size={48} />
        <div className="space-y-1">
          <h2 className="font-display font-bold text-[20px] text-ink">
            Would you like a short pause?
          </h2>
          <p className="font-body text-[15px] text-muted">
            {content?.note ?? "You can keep going, rest for two minutes, or try another topic."}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2.5">
        <Button
          variant="primary"
          size="md"
          onClick={callbacks?.onContinue}
          data-testid="break-keep-going-btn"
        >
          Keep going
        </Button>
        <Button
          variant="quiet"
          size="md"
          onClick={callbacks?.onTakeBreak ?? callbacks?.onBackHome}
          data-testid="break-rest-btn"
        >
          Take a 2-minute break
        </Button>
        <Button
          variant="text"
          size="md"
          onClick={callbacks?.onSwitchTopic ?? callbacks?.onBackHome}
          data-testid="break-switch-topic-btn"
        >
          Switch topic
        </Button>
      </div>
    </Card>
  );
}

export interface SummaryCardContent {
  readonly itemsDone?: number;
  readonly changedSkills?: ReadonlyArray<{
    readonly conceptId: string;
    readonly title: string;
    readonly status: StatusType;
  }>;
  readonly sparksEarned?: number;
  readonly nextConceptTitle?: string | null;
  readonly nextConceptStatus?: StatusType;
}

export function SummaryCardScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<SummaryCardProps, SummaryCardContent>) {
  const itemsDone = content?.itemsDone ?? 0;
  const changedSkills = content?.changedSkills ?? [];
  const sparksEarned = content?.sparksEarned ?? 0;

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
        <p className="font-body text-[16px] text-text leading-[1.45]">{props.line}</p>
      </div>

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
        <div className="flex flex-wrap gap-2">
          {changedSkills.map((sk) => (
            <div
              key={sk.conceptId}
              className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-line bg-surface px-3 py-1.5"
            >
              <StatusIcon status={sk.status} size={18} />
              <span className="font-body text-[14px] font-semibold text-ink">{sk.title}</span>
            </div>
          ))}
        </div>
      ) : null}

      {content?.nextConceptTitle ? (
        <div className="rounded-[var(--radius-md)] border border-line bg-surface-2 px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-body text-[13px] font-semibold text-muted">Suggested next</p>
            <p className="font-body text-[15px] font-bold text-ink truncate">
              {content.nextConceptTitle}
            </p>
          </div>
          <StatusIcon status={content.nextConceptStatus ?? "not_assessed"} size={20} />
        </div>
      ) : null}

      {callbacks?.onBackHome || callbacks?.onContinue ? (
        <Button
          variant="primary"
          size="lg"
          onClick={callbacks.onBackHome ?? callbacks.onContinue}
          className="w-full"
        >
          Back to Home
        </Button>
      ) : null}
    </Card>
  );
}
