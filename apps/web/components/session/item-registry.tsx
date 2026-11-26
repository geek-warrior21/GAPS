"use client";

import React, { useEffect, useRef } from "react";
import type { ItemViewDto, RichTextDto, SessionMode } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { BossCharacter } from "@/components/play/BossCharacter";
import { AnswerPad } from "@/components/math/AnswerPad";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { VisualViewer } from "@/components/visuals/VisualViewer";
import {
  getAnotherWayOptions,
  getBossMetaForConcept,
  getConceptStudentTitle,
  getFormatHint,
  getProgressDots,
  getSessionModeSubtitle,
  type HelpRouteKey,
} from "./item-helpers";

export interface ActiveHelpCard {
  readonly kind: "hint" | "explanation" | "worked_example";
  readonly title: string;
  readonly content: unknown;
}

export interface ItemBlockPropsMap {
  "item.top_bar": {
    conceptId: string;
    mode: SessionMode;
    seenItemCount: number;
    stepSeq: number;
    bossHits?: number;
    onExit: () => void;
  };
  "item.question_card": {
    item: ItemViewDto;
    preShownHint?: RichTextDto;
    compactPromptOnly?: boolean;
  };
  "item.help_row": {
    hidden: boolean;
    loadingHelp: boolean;
    menuOpen: boolean;
    onToggleMenu: () => void;
    onCloseMenu: () => void;
    onRequestHint: () => void;
    onRequestAnotherWay: (route: HelpRouteKey) => void;
    onRequestExample: () => void;
    allowAiRephrase?: boolean;
  };
  "item.feedback_drawer": {
    feedbackMessage?: RichTextDto;
    feedbackText?: string | null;
    feedbackHint?: RichTextDto;
    errorMessage?: string | null;
    activeHelp: ActiveHelpCard | null;
  };
  "item.answer_pad": {
    padKey: string;
    item: ItemViewDto;
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    disabled: boolean;
    isSubmitting: boolean;
  };
}

export type ItemBlockType = keyof ItemBlockPropsMap;

export interface ItemSlotBlock<T extends ItemBlockType = ItemBlockType> {
  id: string;
  type: T;
  props: ItemBlockPropsMap[T];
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

function LightbulbIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
      aria-hidden="true"
    >
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      <path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14" />
    </svg>
  );
}

function SwapArrowsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
      aria-hidden="true"
    >
      <path d="M7 10h14l-4-4" />
      <path d="M17 14H3l4 4" />
    </svg>
  );
}

function BookOpenIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
      aria-hidden="true"
    >
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  );
}

export function ItemTopBarElement({
  conceptId,
  mode,
  seenItemCount,
  stepSeq,
  bossHits = 0,
  onExit,
}: ItemBlockPropsMap["item.top_bar"]) {
  const isBoss = mode === "boss";
  const bossMeta = getBossMetaForConcept(conceptId);
  const title = isBoss ? bossMeta.name : getConceptStudentTitle(conceptId);
  const subtitle = getSessionModeSubtitle(mode);
  const dots = getProgressDots(mode, seenItemCount, stepSeq);
  const bossRemainingHp = Math.max(0, 6 - Math.min(6, bossHits));
  const bossHpPct = Math.round((bossRemainingHp / 6) * 100);

  return (
    <div
      role="region"
      aria-label="Session progress"
      className="grid grid-cols-[auto_1fr_auto] items-center gap-3 w-full max-w-[1160px] mx-auto px-4 md:px-6 pt-3 pb-2 shrink-0"
    >
      <button
        type="button"
        onClick={onExit}
        aria-label="Exit"
        data-testid="session-exit-btn"
        className="inline-flex h-[44px] min-w-[44px] items-center justify-center rounded-full border-2 border-line bg-surface px-0 md:px-3.5 text-ink hover:bg-surface-2 transition-colors cursor-pointer ui-focus-ring"
      >
        <CloseXIcon />
        <span className="hidden md:inline font-body text-[14px] font-bold ml-1.5">Exit</span>
      </button>

      {isBoss ? (
        <div className="min-w-0 flex items-center justify-center gap-2.5">
          <BossCharacter character={bossMeta.chapterId} size={40} />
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
          aria-label={`Boss HP: ${bossRemainingHp} of 6 left`}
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
          aria-label={`Step ${dots.activeIndex + 1} of ${dots.total}`}
          className="flex items-center gap-1.5"
        >
          {Array.from({ length: dots.total }).map((_, idx) => {
            const isDone = idx < dots.activeIndex;
            const isCurrent = idx === dots.activeIndex;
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

export function ItemQuestionCardElement({
  item,
  preShownHint,
  compactPromptOnly = false,
}: ItemBlockPropsMap["item.question_card"]) {
  const formatHint = getFormatHint(item);

  return (
    <Card
      tone="surface"
      padding="none"
      className={`paper-on-white shadow-[0_2px_0_var(--line)] ${
        compactPromptOnly ? "p-4 md:px-6 md:py-5" : "p-4 md:px-[34px] md:py-8"
      }`}
    >
      {!compactPromptOnly && preShownHint && preShownHint.length > 0 ? (
        <div className="mb-3 rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2 font-body text-[14px] text-text">
          <span className="font-bold text-primary-deep mr-1.5">Tip:</span>
          <RichTextViewer segments={preShownHint} />
        </div>
      ) : null}

      <div className={compactPromptOnly ? "space-y-1" : "space-y-4"}>
        <div
          className={`font-body font-medium text-ink leading-[1.4] ${
            compactPromptOnly ? "text-[17px] md:text-[20px]" : "text-[19px] md:text-[26px]"
          }`}
        >
          <RichTextViewer
            segments={item.prompt}
            size="lg"
            className={
              compactPromptOnly
                ? "!text-[17px] md:!text-[20px] !leading-[1.4] text-ink"
                : "!text-[19px] md:!text-[26px] !leading-[1.4] text-ink"
            }
          />
        </div>

        {!compactPromptOnly && item.visual ? (
          <div className="pt-1">
            <VisualViewer visual={item.visual} />
          </div>
        ) : null}

        {!compactPromptOnly ? (
          <p className="font-body text-[15px] font-normal text-muted leading-[1.4]">{formatHint}</p>
        ) : null}
      </div>
    </Card>
  );
}

export function ItemHelpRowElement({
  hidden,
  loadingHelp,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onRequestHint,
  onRequestAnotherWay,
  onRequestExample,
  allowAiRephrase = false,
}: ItemBlockPropsMap["item.help_row"]) {
  const menuWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        onCloseMenu();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseMenu();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen, onCloseMenu]);

  if (hidden) return null;

  const anotherWayOptions = getAnotherWayOptions({ allowAiRephrase });

  return (
    <div data-testid="help-row" className="flex flex-wrap items-center gap-2 relative">
      <Button
        variant="quiet"
        size="md"
        leadingIcon={<LightbulbIcon />}
        onClick={onRequestHint}
        disabled={loadingHelp}
        data-testid="help-hint-btn"
        className="!min-h-[44px] h-[44px] !px-3 md:!px-4 text-[14px] md:text-[15px]"
      >
        Hint
      </Button>

      <div ref={menuWrapRef} className="relative">
        <Button
          variant="quiet"
          size="md"
          leadingIcon={<SwapArrowsIcon />}
          onClick={onToggleMenu}
          disabled={loadingHelp}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          data-testid="help-another-way-btn"
          className="!min-h-[44px] h-[44px] !px-3 md:!px-4 text-[14px] md:text-[15px]"
        >
          Another way
        </Button>

        {menuOpen ? (
          <div
            role="menu"
            aria-label="Another way explanations"
            className="absolute left-0 top-[calc(100%+6px)] z-30 min-w-[210px] rounded-[var(--radius-md)] border border-line bg-surface p-1.5 shadow-[0_8px_24px_var(--card-shadow)]"
          >
            {anotherWayOptions.map((opt) => (
              <button
                key={opt.route}
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMenu();
                  if (opt.route !== "rephrase") {
                    onRequestAnotherWay(opt.route);
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] text-left font-body text-[15px] font-semibold text-primary-deep hover:bg-primary-soft transition-colors cursor-pointer ui-focus-ring"
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <Button
        variant="quiet"
        size="md"
        leadingIcon={<BookOpenIcon />}
        onClick={onRequestExample}
        disabled={loadingHelp}
        data-testid="help-example-btn"
        className="!min-h-[44px] h-[44px] !px-3 md:!px-4 text-[14px] md:text-[15px]"
      >
        <span className="md:hidden">Example</span>
        <span className="hidden md:inline">Show me an example</span>
      </Button>
    </div>
  );
}

export function ItemFeedbackDrawerElement({
  feedbackMessage,
  feedbackText,
  feedbackHint,
  errorMessage,
  activeHelp,
}: ItemBlockPropsMap["item.feedback_drawer"]) {
  const hasFeedback = Boolean(
    (feedbackMessage && feedbackMessage.length > 0) || feedbackText || errorMessage,
  );
  if (!hasFeedback && !activeHelp) return null;

  const workedExampleData =
    activeHelp?.kind === "worked_example"
      ? (activeHelp.content as { steps?: RichTextDto[]; result?: RichTextDto })
      : null;

  return (
    <div className="space-y-3">
      {hasFeedback ? (
        <Card tone="feedback" padding="md" role="status" aria-live="polite" className="!p-4">
          {errorMessage ? (
            <p className="font-body text-[15px] font-semibold text-ink">{errorMessage}</p>
          ) : null}
          {feedbackMessage && feedbackMessage.length > 0 ? (
            <div className="font-body text-[16px] font-semibold text-ink leading-[1.45]">
              <RichTextViewer segments={feedbackMessage} />
            </div>
          ) : feedbackText ? (
            <p className="font-body text-[16px] font-semibold text-ink leading-[1.45]">
              {feedbackText}
            </p>
          ) : null}
          {feedbackHint && feedbackHint.length > 0 ? (
            <div className="mt-2 pt-2 border-t border-feedback-line/50 font-body text-[15px] text-text leading-[1.4]">
              <RichTextViewer segments={feedbackHint} />
            </div>
          ) : null}
        </Card>
      ) : null}

      {activeHelp ? (
        <Card tone="surface" padding="md" className="!p-4 shadow-[0_2px_0_var(--line)]">
          <p className="font-body text-[14px] font-bold text-primary-deep mb-1.5">
            {activeHelp.title}
          </p>
          {activeHelp.kind === "worked_example" && workedExampleData ? (
            <div className="space-y-2">
              {workedExampleData.steps?.map((st, idx) => (
                <div key={idx} className="font-body text-[15px] text-ink leading-[1.45]">
                  <RichTextViewer segments={st} />
                </div>
              ))}
              {workedExampleData.result ? (
                <div className="pt-2 border-t border-line font-body text-[15px] font-bold text-primary-deep">
                  <RichTextViewer segments={workedExampleData.result} />
                </div>
              ) : null}
            </div>
          ) : Array.isArray(activeHelp.content) ? (
            <div className="font-body text-[15px] text-ink leading-[1.45]">
              <RichTextViewer segments={activeHelp.content as RichTextDto} />
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

export function ItemAnswerPadElement({
  padKey,
  item,
  value,
  onChange,
  onSubmit,
  disabled,
  isSubmitting,
}: ItemBlockPropsMap["item.answer_pad"]) {
  return (
    <AnswerPad
      key={padKey}
      inputSpec={item.input}
      itemPrompt={item.prompt}
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      disabled={disabled}
      isSubmitting={isSubmitting}
    />
  );
}

const ITEM_ELEMENT_RENDERERS = {
  "item.top_bar": ItemTopBarElement,
  "item.question_card": ItemQuestionCardElement,
  "item.help_row": ItemHelpRowElement,
  "item.feedback_drawer": ItemFeedbackDrawerElement,
  "item.answer_pad": ItemAnswerPadElement,
} as const;

export function ItemElementRenderer({ block }: { block: ItemSlotBlock }) {
  switch (block.type) {
    case "item.top_bar":
      return <ItemTopBarElement {...(block.props as ItemBlockPropsMap["item.top_bar"])} />;
    case "item.question_card":
      return (
        <ItemQuestionCardElement {...(block.props as ItemBlockPropsMap["item.question_card"])} />
      );
    case "item.help_row":
      return <ItemHelpRowElement {...(block.props as ItemBlockPropsMap["item.help_row"])} />;
    case "item.feedback_drawer":
      return (
        <ItemFeedbackDrawerElement
          {...(block.props as ItemBlockPropsMap["item.feedback_drawer"])}
        />
      );
    case "item.answer_pad":
      return <ItemAnswerPadElement {...(block.props as ItemBlockPropsMap["item.answer_pad"])} />;
  }
}

export { ITEM_ELEMENT_RENDERERS };
