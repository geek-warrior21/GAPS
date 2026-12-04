"use client";

import React, { useState } from "react";
import type { ItemViewDto, RichTextDto } from "@gaps/contracts";
import type { AttemptMode } from "@gaps/contracts/intel";
import type { ItemCardProps } from "@gaps/registry";
import { AnswerPad } from "@/components/math/AnswerPad";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { getFormatHint } from "@/components/session/item-helpers";
import { Card } from "@/components/ui/Card";
import type { ScreenRenderContext } from "../types";
import { VisualInline } from "./VisualInline";

export interface ItemCardContent {
  readonly item: ItemViewDto;
  readonly visualRole?: "prompt" | "scaffold";
  readonly context?: AttemptMode;
  /** A hint already shown with the item, drawn as a tip above the prompt. */
  readonly preShownHint?: RichTextDto;
  /** After a first miss the card collapses to the prompt alone. */
  readonly compact?: boolean;
  /**
   * "separate" when the screen draws the answer input as its own input.* component (the
   * session player's answer column); otherwise the card draws the input below the prompt.
   */
  readonly inputPlacement?: "inline" | "separate";
}

export function ItemCardScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<ItemCardProps, ItemCardContent>) {
  const [localAnswer, setLocalAnswer] = useState("");
  const item = content?.item;

  if (!item) {
    return (
      <Card tone="surface" padding="md" data-testid="item-card-empty">
        <p className="font-body text-[16px] text-muted">Loading question…</p>
      </Card>
    );
  }

  const compact = Boolean(content?.compact);
  const preShownHint = content?.preShownHint;
  const aids = props.inputAids;

  const card = (
    <Card
      tone="surface"
      padding="none"
      data-testid="question-card"
      className={`paper-on-white shadow-[0_2px_0_var(--line)] ${
        compact ? "p-4 md:px-6 md:py-5" : "p-4 md:px-[34px] md:py-8"
      }`}
    >
      {!compact && preShownHint && preShownHint.length > 0 ? (
        <div className="mb-3 rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2 font-body text-[14px] text-text">
          <span className="font-bold text-primary-deep mr-1.5">Tip:</span>
          <RichTextViewer segments={preShownHint} />
        </div>
      ) : null}

      <div className={compact ? "space-y-1" : "space-y-4"}>
        <div
          data-testid="item-prompt"
          className={`font-body font-medium text-ink leading-[1.4] ${
            compact ? "text-[17px] md:text-[20px]" : "text-[19px] md:text-[26px]"
          }`}
        >
          <RichTextViewer
            segments={item.prompt}
            size="lg"
            className={
              compact
                ? "!text-[17px] md:!text-[20px] !leading-[1.4] text-ink"
                : "!text-[19px] md:!text-[26px] !leading-[1.4] text-ink"
            }
          />
        </div>

        {!compact && item.visual ? (
          <div
            className="pt-1"
            data-testid="item-visual"
            data-visual-role={content?.visualRole ?? "prompt"}
          >
            <VisualInline visual={item.visual} />
          </div>
        ) : null}

        {!compact ? (
          <p className="font-body text-[15px] font-normal text-muted leading-[1.4]">
            {getFormatHint(item)}
          </p>
        ) : null}

        {!compact && aids?.wordBank && aids.wordBank.length > 0 ? (
          <div className="flex flex-wrap gap-2" aria-label="Word bank">
            {aids.wordBank.map((w) => (
              <span
                key={w}
                className="inline-flex items-center rounded-full bg-surface-2 border border-line px-3 py-1 font-body text-[13px] font-semibold text-text"
              >
                {w}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );

  if (content?.inputPlacement === "separate") return card;

  return (
    <div className="space-y-4" data-testid="screen-item-card">
      {card}
      <AnswerPad
        // A fresh pad per item: the pad keeps order, match, blank and unit state of its own.
        key={item.id}
        inputSpec={item.input}
        value={callbacks?.answerValue ?? localAnswer}
        onChange={callbacks?.onAnswerChange ?? setLocalAnswer}
        onSubmit={callbacks?.onSubmitAnswer ?? (() => {})}
        disabled={Boolean(callbacks?.disabled)}
        isSubmitting={callbacks?.isSubmitting}
        itemPrompt={item.prompt}
      />
    </div>
  );
}
