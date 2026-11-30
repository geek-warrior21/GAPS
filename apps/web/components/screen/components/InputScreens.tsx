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
import { RichTextViewer } from "@/components/math/RichTextViewer";
import type { ScreenRenderContext } from "../types";

interface BoundPadContent {
  readonly kind?: ItemViewDto["input"]["kind"];
  readonly value?: string;
  readonly choices?: ReadonlyArray<{ readonly id: string; readonly label: RichTextDto }>;
  readonly prompt?: RichTextDto;
}

function BoundAnswerPad({
  fallbackKind,
  disabled,
  ctx,
}: {
  readonly fallbackKind: ItemViewDto["input"]["kind"];
  readonly disabled: boolean | undefined;
  readonly ctx: ScreenRenderContext<Record<string, unknown>, BoundPadContent>;
}) {
  const [localVal, setLocalVal] = useState(ctx.content?.value ?? "");
  const effectiveVal = ctx.callbacks?.answerValue ?? localVal;
  const handleChange = ctx.callbacks?.onAnswerChange ?? setLocalVal;

  return (
    <AnswerPad
      inputSpec={{
        kind: ctx.content?.kind ?? fallbackKind,
        choices: ctx.content?.choices ? [...ctx.content.choices] : undefined,
      }}
      value={effectiveVal}
      onChange={handleChange}
      onSubmit={ctx.callbacks?.onSubmitAnswer ?? (() => {})}
      disabled={Boolean(disabled || ctx.callbacks?.disabled)}
      isSubmitting={ctx.callbacks?.isSubmitting}
      itemPrompt={ctx.content?.prompt}
    />
  );
}

export function InputNumberScreen(ctx: ScreenRenderContext<InputNumberProps, BoundPadContent>) {
  return <BoundAnswerPad fallbackKind="number" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputFractionScreen(ctx: ScreenRenderContext<InputFractionProps, BoundPadContent>) {
  return (
    <div className="space-y-2.5">
      {ctx.props.simplestReminder ? (
        <p className="font-body text-[13px] font-semibold text-muted">
          Write your answer in simplest form if possible.
        </p>
      ) : null}
      <BoundAnswerPad
        fallbackKind={ctx.props.mixedToggle ? "mixed" : "fraction"}
        disabled={ctx.props.disabled}
        ctx={ctx}
      />
    </div>
  );
}

export function InputDecimalScreen(ctx: ScreenRenderContext<InputDecimalProps, BoundPadContent>) {
  return <BoundAnswerPad fallbackKind="decimal" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputComparisonScreen(
  ctx: ScreenRenderContext<InputComparisonProps, BoundPadContent>,
) {
  return <BoundAnswerPad fallbackKind="comparison" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputChoiceScreen(ctx: ScreenRenderContext<InputChoiceProps, BoundPadContent>) {
  return <BoundAnswerPad fallbackKind="choice" disabled={ctx.props.disabled} ctx={ctx} />;
}

export function InputOrderScreen(ctx: ScreenRenderContext<InputOrderProps, BoundPadContent>) {
  return <BoundAnswerPad fallbackKind="order" disabled={ctx.props.disabled} ctx={ctx} />;
}

interface MultiSelectContent {
  readonly choices?: ReadonlyArray<{ readonly id: string; readonly label: RichTextDto }>;
  readonly selectedIds?: readonly string[];
}

export function InputMultiSelectScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<InputMultiSelectProps, MultiSelectContent>) {
  const [localSelected, setLocalSelected] = useState<string[]>([...(content?.selectedIds ?? [])]);
  const selected = callbacks?.multiSelectIds ?? localSelected;

  const toggle = (id: string) => {
    if (props.disabled || callbacks?.disabled) return;
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    setLocalSelected(next);
    callbacks?.onMultiSelectChange?.(next);
  };

  return (
    <div className="space-y-2" role="group" aria-label="Select all that apply">
      {(content?.choices ?? []).map((opt) => {
        const checked = selected.includes(opt.id);
        return (
          <button
            key={opt.id}
            type="button"
            role="checkbox"
            aria-checked={checked}
            disabled={Boolean(props.disabled || callbacks?.disabled)}
            onClick={() => toggle(opt.id)}
            className={`w-full min-h-[48px] rounded-[var(--radius-md)] border-2 px-4 py-3 text-left flex items-center gap-3 transition-colors ui-focus-ring cursor-pointer ${
              checked
                ? "border-primary bg-primary-soft text-ink"
                : "border-line bg-surface text-text hover:bg-surface-2"
            }`}
          >
            <span
              className={`h-5 w-5 rounded-[4px] border-2 shrink-0 flex items-center justify-center font-body text-[12px] font-bold ${
                checked ? "border-primary bg-primary text-surface" : "border-line bg-surface"
              }`}
              aria-hidden="true"
            >
              {checked ? "x" : ""}
            </span>
            <RichTextViewer segments={opt.label} size="sm" />
          </button>
        );
      })}
    </div>
  );
}

interface MatchContent {
  readonly leftItems?: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly rightOptions?: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly matches?: Readonly<Record<string, string>>;
}

export function InputMatchScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<InputMatchProps, MatchContent>) {
  const [localPairs, setLocalPairs] = useState<Record<string, string>>({
    ...(content?.matches ?? {}),
  });
  const pairs = callbacks?.matchPairs ?? localPairs;
  const rightOptions = content?.rightOptions ?? [];

  const updatePair = (leftId: string, rightId: string) => {
    const next = { ...pairs, [leftId]: rightId };
    setLocalPairs(next);
    callbacks?.onMatchChange?.(next);
  };

  return (
    <div className="space-y-2.5" data-testid="input-match">
      {(content?.leftItems ?? []).map((item) => (
        <div
          key={item.id}
          className="rounded-[var(--radius-md)] border border-line bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="font-body text-[15px] font-bold text-ink">{item.label}</span>
          <label className="inline-flex items-center gap-2 font-body text-[14px] text-muted">
            <span className="sr-only">Match for {item.label}</span>
            <select
              disabled={Boolean(props.disabled || callbacks?.disabled)}
              value={pairs[item.id] ?? ""}
              onChange={(e) => updatePair(item.id, e.target.value)}
              className="min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 font-body text-[14px] font-semibold text-ink ui-focus-ring"
            >
              <option value="">Choose match…</option>
              {rightOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ))}
    </div>
  );
}

interface ClozeContent {
  readonly before?: string;
  readonly after?: string;
  readonly blankValue?: string;
}

export function InputClozeScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<InputClozeProps, ClozeContent>) {
  const [localVal, setLocalVal] = useState(content?.blankValue ?? "");
  const val = callbacks?.clozeValue ?? localVal;
  const handleSet = (next: string) => {
    setLocalVal(next);
    callbacks?.onClozeChange?.(next);
  };

  return (
    <div className="space-y-3" data-testid="input-cloze">
      <div className="rounded-[var(--radius-md)] border border-line bg-surface px-4 py-3.5 font-body text-[16px] text-ink leading-[1.6] flex flex-wrap items-center gap-2">
        {content?.before ? <span>{content.before}</span> : null}
        <input
          type="text"
          aria-label="Fill in the blank"
          disabled={Boolean(props.disabled || callbacks?.disabled)}
          value={val}
          onChange={(e) => handleSet(e.target.value)}
          className="min-h-[44px] min-w-[140px] rounded-[var(--radius-sm)] border-2 border-primary-tint bg-surface-2 px-3 font-body text-[16px] font-bold text-ink ui-focus-ring"
        />
        {content?.after ? <span>{content.after}</span> : null}
      </div>
      {props.wordBank && props.wordBank.length > 0 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Word bank">
          {props.wordBank.map((word) => (
            <button
              key={word}
              type="button"
              disabled={Boolean(props.disabled || callbacks?.disabled)}
              onClick={() => handleSet(word)}
              className="min-h-[44px] rounded-full border border-line bg-surface-2 px-4 font-body text-[14px] font-semibold text-ink hover:bg-primary-soft ui-focus-ring cursor-pointer"
            >
              {word}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface QuantityContent {
  readonly value?: string;
  readonly unit?: string;
  readonly units?: readonly string[];
}

export function InputQuantityScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<InputQuantityProps, QuantityContent>) {
  const [localVal, setLocalVal] = useState(content?.value ?? "");
  const [localUnit, setLocalUnit] = useState(content?.unit ?? content?.units?.[0] ?? "");
  const val = callbacks?.answerValue ?? localVal;
  const unit = callbacks?.quantityUnit ?? localUnit;
  const units = content?.units ?? ["m", "cm", "kg", "g"];

  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="input-quantity">
      <input
        type="text"
        inputMode="decimal"
        aria-label="Quantity number"
        disabled={Boolean(props.disabled || callbacks?.disabled)}
        value={val}
        onChange={(e) => {
          setLocalVal(e.target.value);
          callbacks?.onAnswerChange?.(e.target.value);
        }}
        className="min-h-[48px] w-40 rounded-[var(--radius-sm)] border-2 border-line bg-surface px-3.5 font-body text-[18px] font-bold text-ink tabular-nums ui-focus-ring"
      />
      <label className="inline-flex items-center gap-2 font-body text-[14px] text-muted">
        <span className="sr-only">Unit</span>
        <select
          disabled={Boolean(props.disabled || callbacks?.disabled)}
          value={unit}
          onChange={(e) => {
            setLocalUnit(e.target.value);
            callbacks?.onQuantityUnitChange?.(e.target.value);
          }}
          className="min-h-[48px] rounded-[var(--radius-sm)] border-2 border-line bg-surface-2 px-3 font-body text-[15px] font-bold text-ink ui-focus-ring"
        >
          {units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
