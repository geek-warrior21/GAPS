"use client";

import React, { useState } from "react";
import type { ItemViewDto, RichTextDto } from "@gaps/contracts";
import type {
  InputChoiceProps,
  InputClozeProps,
  InputComparisonProps,
  InputDecimalProps,
  InputFractionProps,
  InputMatchProps,
  InputMultiSelectProps,
  InputNumberProps,
  InputOrderProps,
  InputQuantityProps,
} from "@gaps/registry";
import { AnswerPad } from "@/components/math/AnswerPad";
import type { ScreenRenderContext } from "../types";

type InputSpec = ItemViewDto["input"];
type InputKind = InputSpec["kind"];

/**
 * Content an input component accepts. In a session the player passes the item's full `input`
 * spec; registry fixtures describe the same fields directly.
 */
export interface InputContent {
  readonly input?: InputSpec;
  readonly kind?: InputKind;
  readonly value?: string;
  readonly prompt?: RichTextDto;
  readonly choices?: InputSpec["choices"];
  readonly leftItems?: InputSpec["leftItems"];
  readonly rightOptions?: InputSpec["rightOptions"];
  readonly blankCount?: number;
  readonly units?: readonly string[];
}

function specFrom(
  content: InputContent | undefined,
  fallbackKind: InputKind,
  wordBank?: readonly string[],
): InputSpec {
  if (content?.input) return content.input;
  return {
    kind: content?.kind ?? fallbackKind,
    ...(content?.choices ? { choices: [...content.choices] } : {}),
    ...(content?.leftItems ? { leftItems: [...content.leftItems] } : {}),
    ...(content?.rightOptions ? { rightOptions: [...content.rightOptions] } : {}),
    ...(wordBank && wordBank.length > 0 ? { wordBank: [...wordBank] } : {}),
    ...(content?.blankCount ? { blankCount: content.blankCount } : {}),
    ...(content?.units ? { units: [...content.units] } : {}),
  };
}

/** The one answer input: every input.* component draws the shared AnswerPad. */
function BoundAnswerPad({
  fallbackKind,
  disabled,
  wordBank,
  ctx,
}: {
  readonly fallbackKind: InputKind;
  readonly disabled: boolean | undefined;
  readonly wordBank?: readonly string[];
  readonly ctx: ScreenRenderContext<unknown, InputContent>;
}) {
  const [localVal, setLocalVal] = useState(ctx.content?.value ?? "");
  const effectiveVal = ctx.callbacks?.answerValue ?? localVal;
  const handleChange = ctx.callbacks?.onAnswerChange ?? setLocalVal;

  const spec = specFrom(ctx.content, fallbackKind, wordBank);
  return (
    <AnswerPad
      // A fresh pad per question: the pad keeps order, match, blank and unit state of its own.
      key={JSON.stringify([spec, ctx.content?.prompt ?? null])}
      inputSpec={spec}
      value={effectiveVal}
      onChange={handleChange}
      onSubmit={ctx.callbacks?.onSubmitAnswer ?? (() => {})}
      disabled={Boolean(disabled || ctx.callbacks?.disabled)}
      isSubmitting={ctx.callbacks?.isSubmitting}
      itemPrompt={ctx.content?.prompt}
    />
  );
}

export function InputNumberScreen(ctx: ScreenRenderContext<InputNumberProps, InputContent>) {
  return <BoundAnswerPad fallbackKind="number" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputFractionScreen(ctx: ScreenRenderContext<InputFractionProps, InputContent>) {
  const pad = (
    <BoundAnswerPad
      fallbackKind={ctx.props.mixedToggle ? "mixed" : "fraction"}
      disabled={ctx.props.disabled}
      ctx={ctx}
    />
  );
  if (!ctx.props.simplestReminder) return pad;
  return (
    <div className="space-y-2.5">
      <p className="font-body text-[13px] font-semibold text-muted">
        Write your answer in simplest form if possible.
      </p>
      {pad}
    </div>
  );
}

export function InputDecimalScreen(ctx: ScreenRenderContext<InputDecimalProps, InputContent>) {
  return <BoundAnswerPad fallbackKind="decimal" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputComparisonScreen(
  ctx: ScreenRenderContext<InputComparisonProps, InputContent>,
) {
  return <BoundAnswerPad fallbackKind="comparison" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputChoiceScreen(ctx: ScreenRenderContext<InputChoiceProps, InputContent>) {
  return <BoundAnswerPad fallbackKind="choice" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputMultiSelectScreen(
  ctx: ScreenRenderContext<InputMultiSelectProps, InputContent>,
) {
  return <BoundAnswerPad fallbackKind="multi_select" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputOrderScreen(ctx: ScreenRenderContext<InputOrderProps, InputContent>) {
  return <BoundAnswerPad fallbackKind="order" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputMatchScreen(ctx: ScreenRenderContext<InputMatchProps, InputContent>) {
  return <BoundAnswerPad fallbackKind="match" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputClozeScreen(ctx: ScreenRenderContext<InputClozeProps, InputContent>) {
  return (
    <BoundAnswerPad
      fallbackKind="cloze"
      disabled={ctx.props.disabled}
      wordBank={ctx.props.wordBank}
      ctx={ctx}
    />
  );
}

export function InputQuantityScreen(ctx: ScreenRenderContext<InputQuantityProps, InputContent>) {
  return <BoundAnswerPad fallbackKind="quantity" disabled={ctx.props.disabled} ctx={ctx} />;
}

/** The registry id that draws the answer input for an item's input kind. */
export function inputComponentIdFor(
  kind: InputKind,
):
  | "input.number"
  | "input.fraction"
  | "input.decimal"
  | "input.comparison"
  | "input.choice"
  | "input.multi_select"
  | "input.order"
  | "input.match"
  | "input.cloze"
  | "input.quantity" {
  switch (kind) {
    case "mixed":
    case "fraction":
      return "input.fraction";
    default:
      return `input.${kind}`;
  }
}
