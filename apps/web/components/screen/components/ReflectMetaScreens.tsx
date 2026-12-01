"use client";

import React, { useEffect, useState } from "react";
import type { ComebackCardDto } from "@gaps/contracts";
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
import { BossCharacter } from "@/components/play/BossCharacter";
import { formatSummaryEncouragement } from "@/components/session/item-helpers";
import { SparkIcon, SparksStar } from "@/components/ui/SparksStar";
import { Sprinkles } from "@/components/ui/Sprinkles";
import { StatusChip, StatusIcon, type StatusType } from "@/components/ui/StatusIcon";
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
  /** "lit_up": the full-screen celebration when a concept is newly demonstrated or retained. */
  readonly variant?: "moment" | "lit_up";
  readonly previousStatus?: StatusType;
  readonly newStatus?: "demonstrated" | "retained";
  readonly breakdown?: string;
  readonly comebackCard?: ComebackCardDto | null;
  readonly nextConceptTitle?: string | null;
  readonly nextConceptStatus?: StatusType;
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

function ComebackCard({ comebackCard }: { readonly comebackCard: ComebackCardDto }) {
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

function LitUpCelebration({
  content,
  callbacks,
  reducedMotion,
}: {
  readonly content: CelebrateMomentContent;
  readonly callbacks: ScreenRenderContext["callbacks"];
  readonly reducedMotion: boolean;
}) {
  const sparksAwarded = content.sparksAwarded ?? 0;
  const newStatus = content.newStatus ?? "demonstrated";
  const previousStatus = content.previousStatus ?? "not_assessed";
  const [animatedSparks, setAnimatedSparks] = useState<number>(sparksAwarded);

  useEffect(() => {
    if (reducedMotion || sparksAwarded <= 0) return;
    let frameId = 0;
    const durationMs = 600;
    const startTime = performance.now();
    const tick = (now: number) => {
      const ratio = Math.min(1, (now - startTime) / durationMs);
      setAnimatedSparks(Math.round(ratio * sparksAwarded));
      if (ratio < 1) frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [reducedMotion, sparksAwarded]);

  const displayedSparks = reducedMotion ? sparksAwarded : animatedSparks;
  const heading = newStatus === "retained" ? "Locked in!" : "You can do this now!";

  return (
    <div
      data-testid="celebrate-lit-up"
      role="status"
      aria-live="polite"
      className="min-h-screen bg-ground paper flex flex-col items-center pb-10"
    >
      <section className="hero-card paper relative w-full overflow-hidden !rounded-none !rounded-b-[40px] border-b border-sky-lip/80 px-5 pt-10 pb-8 text-center">
        <Sprinkles animated={!reducedMotion} />

        <div className="relative z-10 max-w-[540px] mx-auto flex flex-col items-center">
          <div className="flex items-center justify-center gap-4 mb-4">
            <div className="rounded-full bg-ring-outer p-2.5">
              <div className="rounded-full bg-ring-inner p-2.5">
                <div className="rounded-full bg-surface p-2.5 shadow-sm relative">
                  <StatusIcon
                    status={newStatus}
                    size={56}
                    aria-hidden
                    className={!reducedMotion ? "lit-up-status-fill" : ""}
                  />
                  {!reducedMotion && previousStatus !== newStatus ? (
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
            {content.skillTitle} lit up on your GapMap.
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

          {content.breakdown ? (
            <p className="mt-1.5 font-body text-[13px] text-muted">{content.breakdown}</p>
          ) : null}
        </div>
      </section>

      <div className="w-full max-w-[540px] px-4 mt-6 space-y-4">
        {content.comebackCard ? <ComebackCard comebackCard={content.comebackCard} /> : null}

        {content.nextConceptTitle ? (
          <Card tone="surface" padding="md" className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-body text-[13px] font-semibold text-muted">Up next</p>
              <p className="font-body text-[16px] font-bold text-ink truncate">
                {content.nextConceptTitle}
              </p>
            </div>
            <StatusIcon status={content.nextConceptStatus ?? "not_assessed"} size={22} />
          </Card>
        ) : null}

        <div className="flex flex-col items-center gap-2 pt-2">
          <Button
            variant="primary"
            size="lg"
            onClick={callbacks?.onContinue}
            data-testid="lit-up-keep-going-btn"
            className="w-full"
          >
            Keep going
          </Button>
          {callbacks?.onTakeBreak ? (
            <Button variant="text" size="md" onClick={callbacks.onTakeBreak}>
              Take a break
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function CelebrateMomentScreen({
  props,
  content,
  callbacks,
  a11y,
}: ScreenRenderContext<CelebrateMomentProps, CelebrateMomentContent>) {
  if (content?.variant === "lit_up") {
    return (
      <LitUpCelebration
        content={content}
        callbacks={callbacks}
        reducedMotion={a11y.reducedMotion}
      />
    );
  }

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
  /** The session's closing note; it becomes the encouragement line (scores and times removed). */
  readonly note?: string | null;
  readonly nextConceptTitle?: string | null;
  readonly nextConceptStatus?: StatusType;
  /** Present on a Boss Battle summary. */
  readonly boss?: {
    readonly chapterId: string;
    readonly bossName: string;
    readonly defeated: boolean;
    readonly weakConcepts: ReadonlyArray<{
      readonly conceptId: string;
      readonly title: string;
      readonly status: StatusType;
    }>;
  };
}

function BossSummary({
  boss,
  sparksEarned,
  callbacks,
}: {
  readonly boss: NonNullable<SummaryCardContent["boss"]>;
  readonly sparksEarned: number;
  readonly callbacks: ScreenRenderContext["callbacks"];
}) {
  const onBackToPlay = callbacks?.onBackToPlay ?? callbacks?.onBackHome;
  if (boss.defeated) {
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
          <BossCharacter character={boss.chapterId} size={64} defeated />
          <Mascot mood="cheer" size={72} />
        </div>

        <h1 className="font-display font-bold text-[28px] md:text-[32px] text-ink leading-[1.15]">
          You beat {boss.bossName}!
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

  const twoWeak = boss.weakConcepts.slice(0, 2);
  const firstWeak = twoWeak[0];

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
            <StatusChip key={item.conceptId} status={item.status} label={item.title} />
          ))}
        </div>
      ) : null}

      <div className="flex flex-col items-center gap-2 pt-1">
        {firstWeak ? (
          <Button
            variant="primary"
            size="lg"
            onClick={() => callbacks?.onPractiseConcept?.(firstWeak.conceptId)}
            className="w-full"
          >
            Practise {firstWeak.title}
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

export function SummaryCardScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<SummaryCardProps, SummaryCardContent>) {
  const itemsDone = content?.itemsDone ?? 0;
  const changedSkills = content?.changedSkills ?? [];
  const sparksEarned = content?.sparksEarned ?? 0;

  if (content?.boss) {
    return <BossSummary boss={content.boss} sparksEarned={sparksEarned} callbacks={callbacks} />;
  }

  // A note the session supplied (even an empty one) wins over the plan's line, as before the port.
  const encouragement = formatSummaryEncouragement(
    content && content.note !== undefined ? content.note : props.line,
  );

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

      {/* Three stat tiles: no score out of a total, no time spent */}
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
                <span className="font-body text-[14px] font-semibold text-ink">{sk.title}</span>
              </div>
            ))}
          </div>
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
