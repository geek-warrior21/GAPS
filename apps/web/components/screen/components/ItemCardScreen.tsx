"use client";

import React, { useState } from "react";
import type { ItemViewDto } from "@gaps/contracts";
import type { AttemptMode } from "@gaps/contracts/intel";
import type { ItemCardProps } from "@gaps/registry";
import { AnswerPad } from "@/components/math/AnswerPad";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { Card } from "@/components/ui/Card";
import type { ScreenRenderContext } from "../types";
import { VisualInline } from "./VisualInline";

export interface ItemCardContent {
  readonly item: ItemViewDto;
  readonly visualRole?: "prompt" | "scaffold";
  readonly context?: AttemptMode;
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

  const aids = props.inputAids;
  const answerVal = callbacks?.answerValue ?? localAnswer;
  const handleAnswerChange = callbacks?.onAnswerChange ?? setLocalAnswer;
  const isBoss = content?.context === "boss";

  return (
    <div className="space-y-4" data-testid="screen-item-card">
      <Card
        tone="surface"
        padding="none"
        data-testid="question-card"
        className="paper-on-white p-5 md:p-7 space-y-5 shadow-[0_2px_0_var(--line)]"
      >
        <div
          data-testid="item-prompt"
          className={`font-display font-bold leading-[1.35] text-ink ${
            isBoss ? "text-[22px] md:text-[26px]" : "text-[20px] md:text-[22px]"
          }`}
        >
          <RichTextViewer segments={item.prompt} size="lg" />
        </div>

        {item.visual ? (
          <div
            className="pt-1"
            data-testid="item-visual"
            data-visual-role={content?.visualRole ?? "prompt"}
          >
            <VisualInline visual={item.visual} />
          </div>
        ) : null}

        {aids?.simplestReminder ? (
          <p className="font-body text-[13px] font-semibold text-muted">
            Write your answer in simplest form if you can.
          </p>
        ) : null}

        {aids?.wordBank && aids.wordBank.length > 0 ? (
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
      </Card>

      <AnswerPad
        inputSpec={item.input}
        value={answerVal}
        onChange={handleAnswerChange}
        onSubmit={callbacks?.onSubmitAnswer ?? (() => {})}
        disabled={Boolean(callbacks?.disabled)}
        isSubmitting={callbacks?.isSubmitting}
        itemPrompt={item.prompt}
      />
    </div>
  );
}
