"use client";

import React, { useState } from "react";
import type {
  InputAnswerReasonProps,
  InputExemplarCompareProps,
  InputTextReaderProps,
  MethodChecklistPlanProps,
  MethodOffAppTaskProps,
} from "@gaps/registry";
import { Card } from "@/components/ui/Card";
import methodMessages from "@/messages/groups/method.json";
import type { ScreenRenderContext } from "../types";

interface SimpleOption {
  readonly id: string;
  readonly label: string;
}

interface SentenceItem {
  readonly id: string;
  readonly text: string;
}

interface VisualAltMeta {
  readonly type: string;
  readonly alt: string;
}

// ── 2. Text reader with sentence picking ───────────────────────────────────────────────────────

export interface InputTextReaderContent {
  readonly mode?: "pick_claim" | "pick_evidence" | "order_events" | "match_cause_effect";
  readonly textId?: string;
  readonly attribution?: string;
  readonly prompt?: string;
  readonly sentences?: readonly SentenceItem[];
  readonly options?: readonly SimpleOption[];
  readonly leftItems?: readonly SimpleOption[];
  readonly rightOptions?: readonly SimpleOption[];
  readonly value?: string;
}

export function InputTextReaderScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<InputTextReaderProps, InputTextReaderContent>) {
  const mode = props.mode ?? content?.mode ?? "pick_evidence";
  const sentences = content?.sentences ?? [];
  const options = content?.options ?? [];
  const leftItems = content?.leftItems ?? [];
  const rightOptions = content?.rightOptions ?? [];

  const [pickedSentences, setPickedSentences] = useState<string[]>([]);
  const [selectedChoice, setSelectedChoice] = useState<string>(content?.value ?? "");
  const [ordered, setOrdered] = useState<SimpleOption[]>(() => [...options]);
  const [matches, setMatches] = useState<Record<string, string>>({});

  const emit = (val: string) => callbacks?.onAnswerChange?.(val);

  const toggleSentence = (id: string) => {
    if (props.disabled) return;
    const next = pickedSentences.includes(id)
      ? pickedSentences.filter((s) => s !== id)
      : [...pickedSentences, id];
    setPickedSentences(next);
    emit(JSON.stringify(next));
  };

  const moveOrder = (idx: number, dir: -1 | 1) => {
    if (props.disabled) return;
    const target = idx + dir;
    if (target < 0 || target >= ordered.length) return;
    const copy = [...ordered];
    const tmp = copy[idx]!;
    copy[idx] = copy[target]!;
    copy[target] = tmp;
    setOrdered(copy);
    emit(JSON.stringify(copy.map((o) => o.id)));
  };

  const setMatch = (leftId: string, rightId: string) => {
    if (props.disabled) return;
    const next = { ...matches, [leftId]: rightId };
    setMatches(next);
    emit(JSON.stringify(next));
  };

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-input-text-reader"
      className="space-y-4 !p-4 shadow-[0_2px_0_var(--line)]"
    >
      {content?.prompt ? (
        <p className="font-body text-[16px] font-semibold text-ink leading-[1.4]">
          {content.prompt}
        </p>
      ) : null}

      {sentences.length > 0 ? (
        <div
          className="rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3 space-y-2"
          aria-label="Reading passage"
        >
          {mode === "pick_evidence" ? (
            <p className="font-body text-[13px] text-muted">{methodMessages.selectSentences}</p>
          ) : null}
          <div className="space-y-2">
            {sentences.map((s) => {
              const active = pickedSentences.includes(s.id);
              return mode === "pick_evidence" ? (
                <button
                  key={s.id}
                  type="button"
                  disabled={props.disabled}
                  aria-pressed={active}
                  onClick={() => toggleSentence(s.id)}
                  className={`w-full min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3 py-2.5 font-body text-[15px] leading-[1.45] transition-colors motion-reduce:transition-none ${
                    active
                      ? "border-primary bg-primary-soft text-ink font-semibold"
                      : "border-line bg-surface text-ink hover:border-primary"
                  }`}
                >
                  {s.text}
                </button>
              ) : (
                <p key={s.id} className="font-body text-[15px] text-ink leading-[1.45]">
                  {s.text}
                </p>
              );
            })}
          </div>
          {content?.attribution ? (
            <p className="font-body text-[12px] text-muted">{content.attribution}</p>
          ) : null}
        </div>
      ) : null}

      {mode === "pick_claim" && options.length > 0 ? (
        <div role="radiogroup" aria-label={content?.prompt ?? "Choose claim"} className="space-y-2">
          {options.map((opt) => {
            const active = selectedChoice === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={props.disabled}
                onClick={() => {
                  setSelectedChoice(opt.id);
                  emit(opt.id);
                }}
                className={`w-full min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3.5 py-2.5 font-body text-[15px] transition-colors motion-reduce:transition-none ${
                  active
                    ? "border-primary bg-primary-soft text-ink font-semibold"
                    : "border-line bg-surface text-ink hover:border-primary"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {mode === "order_events" && ordered.length > 0 ? (
        <ol className="space-y-2" aria-label="Order events">
          {ordered.map((opt, idx) => (
            <li
              key={opt.id}
              className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-line bg-surface px-3 py-2"
            >
              <span className="font-body text-[15px] text-ink">
                {idx + 1}. {opt.label}
              </span>
              <div className="flex gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={props.disabled || idx === 0}
                  aria-label={`${methodMessages.moveUp}: ${opt.label}`}
                  onClick={() => moveOrder(idx, -1)}
                  className="min-h-[44px] min-w-[44px] px-2 rounded-[var(--radius-sm)] border border-line bg-surface-2 font-body text-[12px] font-bold text-ink disabled:opacity-40"
                >
                  {methodMessages.moveUp}
                </button>
                <button
                  type="button"
                  disabled={props.disabled || idx === ordered.length - 1}
                  aria-label={`${methodMessages.moveDown}: ${opt.label}`}
                  onClick={() => moveOrder(idx, 1)}
                  className="min-h-[44px] min-w-[44px] px-2 rounded-[var(--radius-sm)] border border-line bg-surface-2 font-body text-[12px] font-bold text-ink disabled:opacity-40"
                >
                  {methodMessages.moveDown}
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {mode === "match_cause_effect" && leftItems.length > 0 ? (
        <div className="space-y-3" aria-label={methodMessages.matchPairPrompt}>
          {leftItems.map((left) => (
            <div key={left.id} className="space-y-1.5">
              <label
                htmlFor={`match-${left.id}`}
                className="block font-body text-[14px] font-semibold text-ink"
              >
                {left.label}
              </label>
              <select
                id={`match-${left.id}`}
                disabled={props.disabled}
                value={matches[left.id] ?? ""}
                onChange={(e) => setMatch(left.id, e.target.value)}
                className="w-full min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface px-3 font-body text-[15px] text-ink"
              >
                <option value="">—</option>
                {rightOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

// ── 3. Good-vs-weak exemplar compare ───────────────────────────────────────────────────────────

export interface InputExemplarCompareContent {
  readonly mode?: "pick_better" | "pick_fix" | "spot_mistake";
  readonly prompt?: string;
  readonly exampleA?: string;
  readonly exampleB?: string;
  readonly visualA?: VisualAltMeta;
  readonly visualB?: VisualAltMeta;
  readonly options?: readonly SimpleOption[];
  readonly value?: string;
}

export function InputExemplarCompareScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<InputExemplarCompareProps, InputExemplarCompareContent>) {
  const [selected, setSelected] = useState<string>(content?.value ?? "");
  const options = content?.options ?? [];

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-input-exemplar-compare"
      className="space-y-4 !p-4 shadow-[0_2px_0_var(--line)]"
    >
      {content?.prompt ? (
        <p className="font-body text-[16px] font-semibold text-ink leading-[1.4]">
          {content.prompt}
        </p>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {content?.exampleA ? (
          <div className="rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3 space-y-1">
            <p className="font-body text-[12px] font-bold tracking-wide text-primary-deep">
              {methodMessages.exampleA}
            </p>
            <p className="font-body text-[15px] text-ink leading-[1.45]">{content.exampleA}</p>
            {content.visualA ? (
              <p
                className="font-body text-[12px] text-muted"
                role="img"
                aria-label={content.visualA.alt}
              >
                {content.visualA.alt}
              </p>
            ) : null}
          </div>
        ) : null}
        {content?.exampleB ? (
          <div className="rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3 space-y-1">
            <p className="font-body text-[12px] font-bold tracking-wide text-primary-deep">
              {methodMessages.exampleB}
            </p>
            <p className="font-body text-[15px] text-ink leading-[1.45]">{content.exampleB}</p>
            {content.visualB ? (
              <p
                className="font-body text-[12px] text-muted"
                role="img"
                aria-label={content.visualB.alt}
              >
                {content.visualB.alt}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div
        role="radiogroup"
        aria-label={content?.prompt ?? "Compare examples"}
        className="space-y-2"
      >
        {options.map((opt) => {
          const active = selected === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={props.disabled}
              onClick={() => {
                setSelected(opt.id);
                callbacks?.onAnswerChange?.(opt.id);
              }}
              className={`w-full min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3.5 py-2.5 font-body text-[15px] transition-colors motion-reduce:transition-none ${
                active
                  ? "border-primary bg-primary-soft text-ink font-semibold"
                  : "border-line bg-surface text-ink hover:border-primary"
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

// ── 4. Answer + reason pair ────────────────────────────────────────────────────────────────────

export interface InputAnswerReasonContent {
  readonly prompt?: string;
  readonly answerOptions?: readonly SimpleOption[];
  readonly reasonOptions?: readonly SimpleOption[];
  readonly value?: string;
}

function parseInitialPair(raw?: string): { answer: string; reason: string } {
  if (!raw) return { answer: "", reason: "" };
  try {
    const parsed = JSON.parse(raw) as { answer?: string; reason?: string };
    return { answer: parsed.answer ?? "", reason: parsed.reason ?? "" };
  } catch {
    return { answer: "", reason: "" };
  }
}

export function InputAnswerReasonScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<InputAnswerReasonProps, InputAnswerReasonContent>) {
  const initial = parseInitialPair(content?.value);
  const [answer, setAnswer] = useState(initial.answer);
  const [reason, setReason] = useState(initial.reason);

  const emitPair = (nextAnswer: string, nextReason: string) => {
    callbacks?.onAnswerChange?.(JSON.stringify({ answer: nextAnswer, reason: nextReason }));
  };

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-input-answer-reason"
      className="space-y-4 !p-4 shadow-[0_2px_0_var(--line)]"
    >
      {content?.prompt ? (
        <p className="font-body text-[16px] font-semibold text-ink leading-[1.4]">
          {content.prompt}
        </p>
      ) : null}

      <fieldset className="space-y-2">
        <legend className="font-body text-[14px] font-bold text-primary-deep mb-1">
          {methodMessages.chooseAnswer}
        </legend>
        {(content?.answerOptions ?? []).map((opt) => {
          const active = answer === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={props.disabled}
              onClick={() => {
                setAnswer(opt.id);
                emitPair(opt.id, reason);
              }}
              className={`w-full min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3.5 py-2.5 font-body text-[15px] transition-colors motion-reduce:transition-none ${
                active
                  ? "border-primary bg-primary-soft text-ink font-semibold"
                  : "border-line bg-surface text-ink hover:border-primary"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="font-body text-[14px] font-bold text-primary-deep mb-1">
          {methodMessages.chooseReason}
        </legend>
        {(content?.reasonOptions ?? []).map((opt) => {
          const active = reason === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={props.disabled}
              onClick={() => {
                setReason(opt.id);
                emitPair(answer, opt.id);
              }}
              className={`w-full min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3.5 py-2.5 font-body text-[15px] transition-colors motion-reduce:transition-none ${
                active
                  ? "border-primary bg-primary-soft text-ink font-semibold"
                  : "border-line bg-surface text-ink hover:border-primary"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </fieldset>
    </Card>
  );
}

// ── 5. Checklist and if–then plan card (unscored, E3) ──────────────────────────────────────────

export interface MethodChecklistPlanContent {
  readonly mode?: "self_check" | "if_then_plan";
  readonly prompt?: string;
  readonly checklist?: readonly string[];
  readonly ifThenTemplates?: readonly string[];
  readonly value?: string;
}

export function MethodChecklistPlanScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<MethodChecklistPlanProps, MethodChecklistPlanContent>) {
  const checklist = content?.checklist ?? [];
  const templates = content?.ifThenTemplates ?? [];
  const [checked, setChecked] = useState<number[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<string>("");

  const emitState = (nextChecked: number[], nextPlan: string) => {
    callbacks?.onAnswerChange?.(JSON.stringify({ checked: nextChecked, plan: nextPlan }));
  };

  const toggleItem = (idx: number) => {
    if (props.disabled) return;
    const next = checked.includes(idx) ? checked.filter((i) => i !== idx) : [...checked, idx];
    setChecked(next);
    emitState(next, selectedPlan);
  };

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-method-checklist-plan"
      className="space-y-4 !p-4 shadow-[0_2px_0_var(--line)]"
    >
      <p className="font-body text-[13px] font-bold tracking-wide text-primary-deep">
        {methodMessages.checklistHeading}
      </p>
      {content?.prompt ? (
        <p className="font-body text-[16px] font-semibold text-ink leading-[1.4]">
          {content.prompt}
        </p>
      ) : null}

      <ul className="space-y-2">
        {checklist.map((point, idx) => {
          const isChecked = checked.includes(idx);
          return (
            <li key={idx}>
              <button
                type="button"
                role="checkbox"
                aria-checked={isChecked}
                disabled={props.disabled}
                onClick={() => toggleItem(idx)}
                className={`w-full min-h-[44px] flex items-center gap-3 text-left rounded-[var(--radius-sm)] border px-3.5 py-2.5 font-body text-[15px] transition-colors motion-reduce:transition-none ${
                  isChecked
                    ? "border-primary bg-primary-soft text-ink font-semibold"
                    : "border-line bg-surface text-ink hover:border-primary"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-5 w-5 rounded border flex items-center justify-center shrink-0 text-[12px] ${
                    isChecked ? "bg-primary border-primary text-surface" : "border-line bg-surface"
                  }`}
                >
                  {isChecked ? (
                    <svg
                      viewBox="0 0 16 16"
                      className="h-3.5 w-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                    </svg>
                  ) : null}
                </span>
                <span>{point}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {templates.length > 0 ? (
        <fieldset className="space-y-2 pt-2 border-t border-line">
          <legend className="font-body text-[14px] font-bold text-primary-deep mb-1">
            {methodMessages.ifThenHeading}
          </legend>
          {templates.map((tpl, idx) => {
            const active = selectedPlan === tpl;
            return (
              <button
                key={idx}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={props.disabled}
                onClick={() => {
                  setSelectedPlan(tpl);
                  emitState(checked, tpl);
                }}
                className={`w-full min-h-[44px] text-left rounded-[var(--radius-sm)] border px-3.5 py-2.5 font-body text-[14px] leading-[1.4] transition-colors motion-reduce:transition-none ${
                  active
                    ? "border-primary bg-primary-soft text-ink font-semibold"
                    : "border-line bg-surface text-ink hover:border-primary"
                }`}
              >
                {tpl}
              </button>
            );
          })}
        </fieldset>
      ) : null}
    </Card>
  );
}

// ── 6. Off-app task and check-in card (unscored, E3) ───────────────────────────────────────────

export interface MethodOffAppTaskContent {
  readonly prompt?: string;
  readonly steps?: readonly string[];
  readonly minutes?: number;
  readonly days?: number;
  readonly safetyNote?: string;
  readonly value?: string;
}

const CHECKIN_CHOICES = [
  { id: "did_it", label: methodMessages.checkInDidIt },
  { id: "partly", label: methodMessages.checkInPartly },
  { id: "not_yet", label: methodMessages.checkInNotYet },
] as const;

export function MethodOffAppTaskScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<MethodOffAppTaskProps, MethodOffAppTaskContent>) {
  const initialStatus = (() => {
    if (!content?.value) return "";
    try {
      return (JSON.parse(content.value) as { status?: string }).status ?? "";
    } catch {
      return "";
    }
  })();
  const [status, setStatus] = useState(initialStatus);

  const timeLabel = content?.minutes
    ? methodMessages.timeMinutes.replace("{minutes}", String(content.minutes))
    : content?.days
      ? methodMessages.timeDays.replace("{days}", String(content.days))
      : null;

  return (
    <Card
      tone="surface"
      padding="md"
      data-testid="screen-method-off-app-task"
      className="space-y-4 !p-4 shadow-[0_2px_0_var(--line)]"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-body text-[13px] font-bold tracking-wide text-primary-deep">
          {methodMessages.offAppHeading}
        </p>
        {timeLabel ? (
          <span className="rounded-full bg-surface-2 border border-line px-2.5 py-0.5 font-body text-[12px] font-semibold text-ink">
            {timeLabel}
          </span>
        ) : null}
      </div>

      {content?.prompt ? (
        <p className="font-body text-[16px] font-semibold text-ink leading-[1.4]">
          {content.prompt}
        </p>
      ) : null}

      {content?.safetyNote ? (
        <div
          role="note"
          aria-label={methodMessages.safetyNoteLabel}
          className="rounded-[var(--radius-sm)] border border-warning bg-warning-soft p-3 font-body text-[14px] text-ink"
        >
          <span className="font-bold">{methodMessages.safetyNoteLabel}: </span>
          {content.safetyNote}
        </div>
      ) : null}

      <ol className="space-y-2 list-decimal list-inside font-body text-[15px] text-ink leading-[1.45]">
        {(content?.steps ?? []).map((step, idx) => (
          <li key={idx}>{step}</li>
        ))}
      </ol>

      <fieldset className="space-y-2 pt-2 border-t border-line">
        <legend className="font-body text-[14px] font-bold text-primary-deep mb-1">
          {methodMessages.checkInPrompt}
        </legend>
        <div className="grid grid-cols-3 gap-2">
          {CHECKIN_CHOICES.map((c) => {
            const active = status === c.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={props.disabled}
                onClick={() => {
                  setStatus(c.id);
                  callbacks?.onAnswerChange?.(JSON.stringify({ status: c.id }));
                }}
                className={`min-h-[44px] rounded-[var(--radius-sm)] border px-2 py-2 font-body text-[14px] font-semibold transition-colors motion-reduce:transition-none ${
                  active
                    ? "border-primary bg-primary-soft text-ink"
                    : "border-line bg-surface text-ink hover:border-primary"
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </fieldset>
    </Card>
  );
}
