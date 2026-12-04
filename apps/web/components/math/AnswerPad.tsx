"use client";

import React, { useEffect, useState } from "react";
import type { ItemViewDto, RichTextDto } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { RichTextViewer } from "./RichTextViewer";
import {
  isAnswerParseable,
  resolveOrderEntriesFromValue,
  serializeOrderEntries,
  type OrderEntry,
} from "@/components/session/item-helpers";

export interface AnswerPadProps {
  inputSpec: ItemViewDto["input"];
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  isSubmitting?: boolean;
  itemPrompt?: RichTextDto;
}

type EntryMode = "fraction" | "mixed";
type ActiveSlot = "single" | "whole" | "num" | "den";

/** Stable test and option ids for the comparison buttons (symbols are not id-safe). */
const COMPARE_IDS = { "<": "lt", "=": "eq", ">": "gt" } as const;

const COMPARISON_OPTIONS: ReadonlyArray<{
  symbol: "<" | "=" | ">";
  ariaLabel: string;
}> = [
  { symbol: "<", ariaLabel: "is less than" },
  { symbol: "=", ariaLabel: "is equal to" },
  { symbol: ">", ariaLabel: "is greater than" },
];

/**
 * Returns true if the event target (or its ancestor) is an editable form field
 * or contentEditable region so AnswerPad shortcuts never hijack unrelated typing (R18).
 */
export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tagName = el.tagName?.toUpperCase();
  if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  if (
    typeof el.closest === "function" &&
    el.closest("input, textarea, select, [contenteditable='true']")
  ) {
    return true;
  }
  return false;
}

function parseInitialSlots(
  kind: ItemViewDto["input"]["kind"],
  rawValue: string,
): {
  entryMode: EntryMode;
  whole: string;
  num: string;
  den: string;
  single: string;
  activeSlot: ActiveSlot;
} {
  const defaultMode: EntryMode = kind === "mixed" ? "mixed" : "fraction";
  if (kind === "number" || kind === "decimal") {
    return {
      entryMode: defaultMode,
      whole: "",
      num: "",
      den: "",
      single: rawValue.trim(),
      activeSlot: "single",
    };
  }

  const trimmed = rawValue.trim();
  const mixedMatch = /^(-?\d*)\s+(\d*)\/(\d*)$/.exec(trimmed);
  if (mixedMatch) {
    return {
      entryMode: "mixed",
      whole: mixedMatch[1] ?? "",
      num: mixedMatch[2] ?? "",
      den: mixedMatch[3] ?? "",
      single: "",
      activeSlot: "whole",
    };
  }

  const fracMatch = /^(-?\d*)\/(\d*)$/.exec(trimmed);
  if (fracMatch) {
    return {
      entryMode: defaultMode,
      whole: "",
      num: fracMatch[1] ?? "",
      den: fracMatch[2] ?? "",
      single: "",
      activeSlot: defaultMode === "mixed" ? "whole" : "num",
    };
  }

  return {
    entryMode: defaultMode,
    whole: defaultMode === "mixed" ? trimmed : "",
    num: defaultMode === "fraction" ? trimmed : "",
    den: "",
    single: "",
    activeSlot: defaultMode === "mixed" ? "whole" : "num",
  };
}

function composeMathValue(
  isSingleMode: boolean,
  entryMode: EntryMode,
  single: string,
  whole: string,
  num: string,
  den: string,
): string {
  if (isSingleMode) {
    return single;
  }
  if (entryMode === "mixed") {
    if (!whole && !num && !den) return "";
    return `${whole} ${num}/${den}`.trimStart();
  }
  if (!num && !den) return "";
  return `${num}/${den}`;
}

function BackspaceKeyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-6 w-6"
      aria-hidden="true"
    >
      <path d="M21 6H9l-6 6 6 6h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1z" />
      <path d="m17 9.5-5 5" />
      <path d="m12 9.5 5 5" />
    </svg>
  );
}

function MoveBottomBoxIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-6 w-6"
      aria-hidden="true"
    >
      <path d="M6 12h12" />
      <rect x="7" y="15" width="10" height="5" rx="1.5" />
      <path d="M12 3v6" />
      <path d="m9.5 6.5 2.5 2.5 2.5-2.5" />
    </svg>
  );
}

function MoveTopBoxIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-6 w-6"
      aria-hidden="true"
    >
      <rect x="7" y="4" width="10" height="5" rx="1.5" />
      <path d="M6 12h12" />
      <path d="M12 21v-6" />
      <path d="m9.5 17.5 2.5-2.5 2.5 2.5" />
    </svg>
  );
}

function CaretMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-block w-[2px] h-[20px] md:h-[26px] bg-primary rounded-full ml-0.5 animate-pulse motion-reduce:animate-none"
    />
  );
}

function ReorderGripIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-5 w-5 text-muted shrink-0"
      aria-hidden="true"
    >
      <circle cx="7" cy="5.5" r="1.4" />
      <circle cx="13" cy="5.5" r="1.4" />
      <circle cx="7" cy="10" r="1.4" />
      <circle cx="13" cy="10" r="1.4" />
      <circle cx="7" cy="14.5" r="1.4" />
      <circle cx="13" cy="14.5" r="1.4" />
    </svg>
  );
}

export function AnswerPad({
  inputSpec,
  value,
  onChange,
  onSubmit,
  disabled = false,
  isSubmitting = false,
  itemPrompt,
}: AnswerPadProps) {
  const isSingleMode = inputSpec.kind === "number" || inputSpec.kind === "decimal";
  const isNumericPad =
    inputSpec.kind === "fraction" ||
    inputSpec.kind === "mixed" ||
    inputSpec.kind === "number" ||
    inputSpec.kind === "decimal";

  const initialSlots = parseInitialSlots(inputSpec.kind, value);
  const [entryMode, setEntryMode] = useState<EntryMode>(initialSlots.entryMode);
  const [whole, setWhole] = useState<string>(initialSlots.whole);
  const [num, setNum] = useState<string>(initialSlots.num);
  const [den, setDen] = useState<string>(initialSlots.den);
  const [single, setSingle] = useState<string>(initialSlots.single);
  const [activeSlot, setActiveSlot] = useState<ActiveSlot>(initialSlots.activeSlot);

  const [orderItems, setOrderItems] = useState<OrderEntry[]>(() =>
    inputSpec.kind === "order"
      ? resolveOrderEntriesFromValue(inputSpec, value, itemPrompt ?? [])
      : [],
  );

  const initialSelectedIds = (() => {
    if (inputSpec.kind !== "multi_select" || !value.trim()) return [] as string[];
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return value
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
  })();
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);

  const initialMatchPairs = (() => {
    if (inputSpec.kind !== "match" || !value.trim()) return {} as Record<string, string>;
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === "string") out[k] = v;
        }
        return out;
      }
    } catch {
      return {} as Record<string, string>;
    }
    return {} as Record<string, string>;
  })();
  const [matchPairs, setMatchPairs] = useState<Record<string, string>>(initialMatchPairs);

  const clozeCount = inputSpec.kind === "cloze" ? (inputSpec.blankCount ?? 1) : 1;
  const initialClozeBlanks = (() => {
    const empty = Array.from({ length: clozeCount }, () => "");
    if (inputSpec.kind !== "cloze" || !value.trim()) return empty;
    if (value.trim().startsWith("[")) {
      try {
        const parsed: unknown = JSON.parse(value);
        if (Array.isArray(parsed)) {
          return empty.map((_, idx) =>
            typeof parsed[idx] === "string" ? String(parsed[idx]) : "",
          );
        }
      } catch {
        return empty;
      }
    }
    if (clozeCount === 1) {
      return [value];
    }
    return empty;
  })();
  const [clozeBlanks, setClozeBlanks] = useState<string[]>(initialClozeBlanks);
  const [activeBlankIdx, setActiveBlankIdx] = useState<number>(0);

  const initialQuantity = (() => {
    if (inputSpec.kind !== "quantity") return { numVal: "", unitVal: "" };
    const defaultUnit = inputSpec.units?.length === 1 ? (inputSpec.units[0] ?? "") : "";
    if (!value.trim()) return { numVal: "", unitVal: defaultUnit };
    if (value.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(value) as { value?: unknown; unit?: unknown };
        return {
          numVal:
            typeof parsed.value === "string" || typeof parsed.value === "number"
              ? String(parsed.value)
              : "",
          unitVal: typeof parsed.unit === "string" ? parsed.unit : defaultUnit,
        };
      } catch {
        return { numVal: "", unitVal: defaultUnit };
      }
    }
    return { numVal: "", unitVal: defaultUnit };
  })();
  const [quantityNum, setQuantityNum] = useState<string>(initialQuantity.numVal);
  const [quantityUnit, setQuantityUnit] = useState<string>(initialQuantity.unitVal);

  const canCheck = isAnswerParseable(inputSpec, value) && !disabled && !isSubmitting;

  const commitSlots = (
    nextMode: EntryMode,
    nextSingle: string,
    nextWhole: string,
    nextNum: string,
    nextDen: string,
  ) => {
    const composed = composeMathValue(
      isSingleMode,
      nextMode,
      nextSingle,
      nextWhole,
      nextNum,
      nextDen,
    );
    onChange(composed);
  };

  const handleEntryModeChange = (nextMode: EntryMode) => {
    if (disabled || isSubmitting || isSingleMode || nextMode === entryMode) return;
    setEntryMode(nextMode);
    if (nextMode === "fraction") {
      setWhole("");
      setActiveSlot("num");
      commitSlots("fraction", single, "", num, den);
    } else {
      setActiveSlot("whole");
      commitSlots("mixed", single, whole, num, den);
    }
  };

  const updateSlotValue = (slot: ActiveSlot, updater: (prev: string) => string) => {
    if (slot === "single") {
      const next = updater(single);
      setSingle(next);
      commitSlots(entryMode, next, whole, num, den);
    } else if (slot === "whole") {
      const next = updater(whole);
      setWhole(next);
      commitSlots(entryMode, single, next, num, den);
    } else if (slot === "num") {
      const next = updater(num);
      setNum(next);
      commitSlots(entryMode, single, whole, next, den);
    } else {
      const next = updater(den);
      setDen(next);
      commitSlots(entryMode, single, whole, num, next);
    }
  };

  const moveToBottomBox = () => {
    if (isSingleMode || disabled) return;
    if (entryMode === "mixed") {
      if (activeSlot === "whole") {
        setActiveSlot("num");
      } else {
        setActiveSlot("den");
      }
      return;
    }
    setActiveSlot("den");
  };

  const moveToTopBox = () => {
    if (isSingleMode || disabled) return;
    if (entryMode === "mixed") {
      if (activeSlot === "den") {
        setActiveSlot("num");
      } else {
        setActiveSlot("whole");
      }
      return;
    }
    setActiveSlot("num");
  };

  const handleDigitPress = (digit: string) => {
    if (disabled || isSubmitting) return;
    updateSlotValue(activeSlot, (prev) => {
      const rawDigits = prev.replace(/[-.]/g, "");
      if (rawDigits.length >= 6) return prev;
      return `${prev}${digit}`;
    });
  };

  const handleDecimalPress = () => {
    if (disabled || isSubmitting || !isSingleMode) return;
    updateSlotValue("single", (prev) => {
      if (prev.includes(".")) return prev;
      return prev.length === 0 || prev === "-" ? `${prev}0.` : `${prev}.`;
    });
  };

  const handleMinusPress = () => {
    if (disabled || isSubmitting) return;
    const targetSlot: ActiveSlot = isSingleMode
      ? "single"
      : entryMode === "mixed"
        ? "whole"
        : "num";
    updateSlotValue(targetSlot, (prev) => (prev.startsWith("-") ? prev.slice(1) : `-${prev}`));
  };

  const handleDeletePress = () => {
    if (disabled || isSubmitting) return;
    const currentText =
      activeSlot === "single"
        ? single
        : activeSlot === "whole"
          ? whole
          : activeSlot === "num"
            ? num
            : den;

    if (currentText.length > 0) {
      updateSlotValue(activeSlot, (prev) => prev.slice(0, -1));
      return;
    }

    if (!isSingleMode) {
      if (activeSlot === "den") {
        setActiveSlot("num");
      } else if (activeSlot === "num" && entryMode === "mixed") {
        setActiveSlot("whole");
      }
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (disabled || isSubmitting) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableKeyboardTarget(e.target)) return;

      if (e.key === "Enter" && canCheck) {
        e.preventDefault();
        onSubmit();
        return;
      }

      if (inputSpec.kind === "comparison") {
        if (e.key === "<" || e.key === "=" || e.key === ">") {
          e.preventDefault();
          onChange(e.key);
        }
        return;
      }

      if (!isNumericPad) return;

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigitPress(e.key);
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        if (!isSingleMode) {
          setActiveSlot("den");
        }
        return;
      }

      if (e.key === " " && !isSingleMode && entryMode === "mixed") {
        e.preventDefault();
        if (activeSlot === "whole") {
          setActiveSlot("num");
        } else if (activeSlot === "num") {
          setActiveSlot("den");
        }
        return;
      }

      if (e.key === ".") {
        if (isSingleMode) {
          e.preventDefault();
          handleDecimalPress();
        }
        return;
      }

      if (e.key === "-") {
        e.preventDefault();
        handleMinusPress();
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        handleDeletePress();
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveToBottomBox();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveToTopBox();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  // 1. Comparison input (<, =, >)
  if (inputSpec.kind === "comparison") {
    const selectedSymbolLabel =
      COMPARISON_OPTIONS.find((opt) => opt.symbol === value)?.ariaLabel ?? "None selected";
    return (
      <div
        data-testid="answer-pad"
        className="bg-surface md:rounded-[32px] md:border md:border-line rounded-t-[26px] border-t border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-4 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:p-6"
      >
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          Selected comparison: {selectedSymbolLabel}
        </div>
        <div className="flex flex-col gap-4">
          <div
            className="flex items-center justify-center gap-3"
            role="group"
            aria-label="Comparison symbol"
          >
            {COMPARISON_OPTIONS.map((opt) => {
              const selected = value === opt.symbol;
              return (
                <button
                  key={opt.symbol}
                  type="button"
                  data-testid={`answer-compare-${COMPARE_IDS[opt.symbol]}`}
                  data-option-id={opt.symbol}
                  aria-label={opt.ariaLabel}
                  aria-pressed={selected}
                  onClick={() => onChange(opt.symbol)}
                  disabled={disabled}
                  className={`h-[72px] w-[72px] rounded-[var(--radius-md)] font-body font-extrabold text-[32px] tabular-nums flex items-center justify-center transition-all cursor-pointer ui-focus-ring ${
                    selected
                      ? "bg-primary text-surface border-2 border-primary shadow-[0_2px_0_var(--primary-lip)]"
                      : "bg-surface text-ink border-2 border-line hover:bg-surface-2 hover:border-primary-tint"
                  }`}
                >
                  {opt.symbol}
                </button>
              );
            })}
          </div>

          <Button
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={!canCheck}
            className="w-full md:h-[58px]"
          >
            {isSubmitting ? "Checking..." : "Check"}
          </Button>
        </div>
      </div>
    );
  }

  // 2. Choice input (radio cards)
  if (inputSpec.kind === "choice" && inputSpec.choices) {
    return (
      <div
        data-testid="answer-pad"
        className="bg-surface md:rounded-[32px] md:border md:border-line rounded-t-[26px] border-t border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-4 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:p-6"
      >
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {value ? "Choice selected" : "No choice selected"}
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Answer choices">
            {inputSpec.choices.map((choice) => {
              const selected = value === choice.id;
              return (
                <button
                  key={choice.id}
                  type="button"
                  role="radio"
                  data-testid={`answer-option-${choice.id}`}
                  data-option-id={choice.id}
                  aria-checked={selected}
                  onClick={() => onChange(choice.id)}
                  disabled={disabled}
                  className={`min-h-[56px] w-full rounded-[20px] border-2 px-4 py-3 text-left flex items-center gap-3 transition-colors cursor-pointer ui-focus-ring ${
                    selected
                      ? "border-primary bg-primary-soft text-ink"
                      : "border-line bg-surface text-ink hover:bg-surface-2"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-5 w-5 rounded-full border-2 shrink-0 flex items-center justify-center ${
                      selected ? "border-primary bg-primary" : "border-line bg-surface"
                    }`}
                  >
                    {selected ? <span className="h-2 w-2 rounded-full bg-surface" /> : null}
                  </span>
                  <div className="font-body text-[16px] md:text-[17px] font-semibold text-ink">
                    <RichTextViewer segments={choice.label as RichTextDto} />
                  </div>
                </button>
              );
            })}
          </div>

          <Button
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={!canCheck}
            className="w-full md:h-[58px] mt-1"
          >
            {isSubmitting ? "Checking..." : "Check"}
          </Button>
        </div>
      </div>
    );
  }

  // 3. Multi-select input (checkbox cards)
  if (inputSpec.kind === "multi_select" && inputSpec.choices) {
    const toggleChoice = (choiceId: string) => {
      const exists = selectedIds.includes(choiceId);
      const nextIds = exists
        ? selectedIds.filter((id) => id !== choiceId)
        : [...selectedIds, choiceId];
      setSelectedIds(nextIds);
      onChange(nextIds.length > 0 ? JSON.stringify(nextIds) : "");
    };

    return (
      <div
        data-testid="answer-pad"
        className="bg-surface md:rounded-[32px] md:border md:border-line rounded-t-[26px] border-t border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-4 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:p-6"
      >
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {selectedIds.length} options selected
        </div>
        <div className="flex flex-col gap-3">
          <div
            className="flex flex-col gap-2.5"
            role="group"
            aria-label="Select all matching options"
          >
            {inputSpec.choices.map((choice) => {
              const checked = selectedIds.includes(choice.id);
              return (
                <button
                  key={choice.id}
                  type="button"
                  role="checkbox"
                  data-testid={`answer-option-${choice.id}`}
                  data-option-id={choice.id}
                  aria-checked={checked}
                  onClick={() => toggleChoice(choice.id)}
                  disabled={disabled}
                  className={`min-h-[56px] w-full rounded-[20px] border-2 px-4 py-3 text-left flex items-center gap-3 transition-colors cursor-pointer ui-focus-ring ${
                    checked
                      ? "border-primary bg-primary-soft text-ink"
                      : "border-line bg-surface text-ink hover:bg-surface-2"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-5 w-5 rounded-[6px] border-2 shrink-0 flex items-center justify-center text-[12px] font-bold ${
                      checked
                        ? "border-primary bg-primary text-surface"
                        : "border-line bg-surface text-transparent"
                    }`}
                  >
                    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                      <path
                        d="M2.5 6.5 5 9l4.5-5.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <div className="font-body text-[16px] md:text-[17px] font-semibold text-ink">
                    <RichTextViewer segments={choice.label as RichTextDto} />
                  </div>
                </button>
              );
            })}
          </div>

          <Button
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={!canCheck}
            className="w-full md:h-[58px] mt-1"
          >
            {isSubmitting ? "Checking..." : "Check"}
          </Button>
        </div>
      </div>
    );
  }

  // 4. Match input (pair each left item with a right option)
  if (inputSpec.kind === "match" && inputSpec.leftItems && inputSpec.rightOptions) {
    const handleMatchSelect = (leftId: string, rightId: string) => {
      const next = { ...matchPairs };
      if (rightId) {
        next[leftId] = rightId;
      } else {
        delete next[leftId];
      }
      setMatchPairs(next);
      onChange(Object.keys(next).length > 0 ? JSON.stringify(next) : "");
    };

    return (
      <div
        data-testid="answer-pad"
        className="bg-surface md:rounded-[32px] md:border md:border-line rounded-t-[26px] border-t border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-4 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:p-6"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2.5" role="group" aria-label="Match items">
            {inputSpec.leftItems.map((left) => (
              <div
                key={left.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-[var(--radius-md)] border-2 border-line bg-surface px-3 py-2.5"
              >
                <span className="font-body text-[15px] font-bold text-ink">{left.label}</span>
                <select
                  data-testid={`answer-match-${left.id}`}
                  aria-label={`Match for ${left.label}`}
                  value={matchPairs[left.id] ?? ""}
                  onChange={(e) => handleMatchSelect(left.id, e.target.value)}
                  disabled={disabled}
                  className="min-h-[44px] sm:min-w-[200px] rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2 font-body text-[15px] font-semibold text-ink ui-focus-ring"
                >
                  <option value="">Choose a match...</option>
                  {inputSpec.rightOptions?.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <Button
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={!canCheck}
            className="w-full md:h-[58px] mt-1"
          >
            {isSubmitting ? "Checking..." : "Check"}
          </Button>
        </div>
      </div>
    );
  }

  // 5. Cloze input (1..6 text blanks + optional word bank chips)
  if (inputSpec.kind === "cloze") {
    const commitCloze = (nextBlanks: string[]) => {
      setClozeBlanks(nextBlanks);
      const hasAny = nextBlanks.some((b) => b.trim().length > 0);
      if (!hasAny) {
        onChange("");
        return;
      }
      onChange(
        nextBlanks.length === 1
          ? (nextBlanks[0] ?? "").trim()
          : JSON.stringify(nextBlanks.map((b) => b.trim())),
      );
    };

    const handleWordBankPick = (word: string) => {
      const next = [...clozeBlanks];
      const targetIdx = Math.min(Math.max(0, activeBlankIdx), next.length - 1);
      next[targetIdx] = word;
      commitCloze(next);
      if (next.length > 1) {
        setActiveBlankIdx((targetIdx + 1) % next.length);
      }
    };

    return (
      <div
        data-testid="answer-pad"
        className="bg-surface md:rounded-[32px] md:border md:border-line rounded-t-[26px] border-t border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-4 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:p-6"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2.5">
            {clozeBlanks.map((blankVal, idx) => (
              <label key={idx} className="flex flex-col gap-1">
                {clozeBlanks.length > 1 ? (
                  <span className="font-body text-[13px] font-bold text-text">Blank {idx + 1}</span>
                ) : null}
                <input
                  type="text"
                  data-testid={`answer-blank-${idx}`}
                  aria-label={clozeBlanks.length > 1 ? `Blank ${idx + 1}` : "Fill in the blank"}
                  value={blankVal}
                  onFocus={() => setActiveBlankIdx(idx)}
                  onChange={(e) => {
                    const next = [...clozeBlanks];
                    next[idx] = e.target.value;
                    commitCloze(next);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && canCheck) {
                      e.preventDefault();
                      onSubmit();
                    }
                  }}
                  disabled={disabled}
                  placeholder="Type your answer..."
                  className="min-h-[48px] w-full rounded-[var(--radius-md)] border-2 border-line bg-surface px-3.5 py-2 font-body text-[16px] font-semibold text-ink focus:border-primary ui-focus-ring"
                />
              </label>
            ))}
          </div>

          {inputSpec.wordBank && inputSpec.wordBank.length > 0 ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Word bank">
              {inputSpec.wordBank.map((word, wordIdx) => (
                <button
                  key={word}
                  type="button"
                  data-testid={`answer-word-${wordIdx}`}
                  data-option-id={word}
                  disabled={disabled}
                  onClick={() => handleWordBankPick(word)}
                  className="min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-1.5 font-body text-[14px] font-bold text-ink hover:border-primary hover:bg-primary-soft cursor-pointer ui-focus-ring"
                >
                  {word}
                </button>
              ))}
            </div>
          ) : null}

          <Button
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={!canCheck}
            className="w-full md:h-[58px] mt-1"
          >
            {isSubmitting ? "Checking..." : "Check"}
          </Button>
        </div>
      </div>
    );
  }

  // 6. Quantity input (exact number + unit)
  if (inputSpec.kind === "quantity") {
    const commitQuantity = (nextNum: string, nextUnit: string) => {
      setQuantityNum(nextNum);
      setQuantityUnit(nextUnit);
      if (!nextNum.trim() && !nextUnit.trim()) {
        onChange("");
        return;
      }
      onChange(JSON.stringify({ value: nextNum.trim(), unit: nextUnit.trim() }));
    };

    const unitChoices = inputSpec.units ?? [];
    // An empty unit list (not a missing one) means a plain number: no unit field (§A20.14).
    const plainNumber = inputSpec.units !== undefined && inputSpec.units.length === 0;

    return (
      <div
        data-testid="answer-pad"
        className="bg-surface md:rounded-[32px] md:border md:border-line rounded-t-[26px] border-t border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-4 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:p-6"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <label className="flex-1 flex flex-col gap-1">
              <span className="font-body text-[13px] font-bold text-text">Number</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="answer-quantity-value"
                aria-label="Quantity value"
                value={quantityNum}
                onChange={(e) => commitQuantity(e.target.value, quantityUnit)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canCheck) {
                    e.preventDefault();
                    onSubmit();
                  }
                }}
                disabled={disabled}
                placeholder="e.g. 12 or 3/4"
                className="min-h-[48px] w-full rounded-[var(--radius-md)] border-2 border-line bg-surface px-3.5 py-2 font-body text-[18px] font-bold tabular-nums text-ink focus:border-primary ui-focus-ring"
              />
            </label>
            {plainNumber ? null : (
              <label className="sm:w-[180px] flex flex-col gap-1">
                <span className="font-body text-[13px] font-bold text-text">Unit</span>
                {unitChoices.length > 0 ? (
                  <select
                    data-testid="answer-quantity-unit"
                    aria-label="Quantity unit"
                    value={quantityUnit}
                    onChange={(e) => commitQuantity(quantityNum, e.target.value)}
                    disabled={disabled}
                    className="min-h-[48px] w-full rounded-[var(--radius-md)] border-2 border-line bg-surface-2 px-3 py-2 font-body text-[16px] font-bold text-ink focus:border-primary ui-focus-ring"
                  >
                    <option value="">Unit...</option>
                    {unitChoices.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    data-testid="answer-quantity-unit"
                    aria-label="Quantity unit"
                    value={quantityUnit}
                    onChange={(e) => commitQuantity(quantityNum, e.target.value)}
                    disabled={disabled}
                    placeholder="Unit"
                    className="min-h-[48px] w-full rounded-[var(--radius-md)] border-2 border-line bg-surface px-3 py-2 font-body text-[16px] font-bold text-ink focus:border-primary ui-focus-ring"
                  />
                )}
              </label>
            )}
          </div>

          <Button
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={!canCheck}
            className="w-full md:h-[58px] mt-1"
          >
            {isSubmitting ? "Checking..." : "Check"}
          </Button>
        </div>
      </div>
    );
  }

  // 7. Order input (reorder list with accessible 44px up/down controls)
  if (inputSpec.kind === "order") {
    const moveOrderItem = (fromIdx: number, delta: -1 | 1) => {
      const toIdx = fromIdx + delta;
      if (toIdx < 0 || toIdx >= orderItems.length) return;
      const next = [...orderItems];
      const [moved] = next.splice(fromIdx, 1);
      if (moved !== undefined) {
        next.splice(toIdx, 0, moved);
        setOrderItems(next);
        onChange(serializeOrderEntries(next));
      }
    };

    return (
      <div
        data-testid="answer-pad"
        className="bg-surface md:rounded-[32px] md:border md:border-line rounded-t-[26px] border-t border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-4 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:p-6"
      >
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          Current order: {orderItems.map((entry) => entry.label).join(", ")}
        </div>
        <div className="flex flex-col gap-3">
          <div
            className="flex flex-col gap-2"
            role="list"
            aria-label="Order items from smallest to largest"
          >
            {orderItems.map((entry, idx) => (
              <div
                key={`${entry.id}-${idx}`}
                role="listitem"
                data-testid={`answer-order-${entry.id}`}
                data-option-id={entry.id}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border-2 border-line bg-surface px-3 py-1.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ReorderGripIcon />
                  <span className="font-body font-bold text-[18px] text-ink tabular-nums">
                    {entry.label}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid={`answer-order-up-${entry.id}`}
                    aria-label={`Move ${entry.label} up`}
                    disabled={disabled || idx === 0}
                    onClick={() => moveOrderItem(idx, -1)}
                    className="h-[44px] w-[44px] inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-line bg-surface-2 text-primary-deep disabled:opacity-40 cursor-pointer ui-focus-ring"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m18 15-6-6-6 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    data-testid={`answer-order-down-${entry.id}`}
                    aria-label={`Move ${entry.label} down`}
                    disabled={disabled || idx === orderItems.length - 1}
                    onClick={() => moveOrderItem(idx, 1)}
                    className="h-[44px] w-[44px] inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-line bg-surface-2 text-primary-deep disabled:opacity-40 cursor-pointer ui-focus-ring"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </div>
              </div>
            ))}
          </div>

          <Button
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={!canCheck}
            className="w-full md:h-[58px]"
          >
            {isSubmitting ? "Checking..." : "Check"}
          </Button>
        </div>
      </div>
    );
  }

  // 4. Math numeric / fraction / mixed / decimal pad
  const readablePreview = isSingleMode
    ? single || "No answer entered"
    : entryMode === "mixed"
      ? `Whole ${whole || "blank"}, top ${num || "blank"}, bottom ${den || "blank"}`
      : `Top ${num || "blank"}, bottom ${den || "blank"}`;

  const renderSlotBox = (slot: ActiveSlot, slotValue: string, label: string, sizeClass: string) => {
    const isActive = activeSlot === slot;
    return (
      <button
        type="button"
        onClick={() => setActiveSlot(slot)}
        disabled={disabled}
        aria-label={`${label}: ${slotValue || "empty"}`}
        aria-current={isActive ? "true" : undefined}
        className={`inline-flex items-center justify-center rounded-[10px] font-body font-bold tabular-nums text-ink transition-all cursor-pointer select-none ${sizeClass} ${
          isActive
            ? "border-2 border-primary bg-surface shadow-[0_0_0_4px_var(--primary-tint)]"
            : "border-2 border-line bg-surface hover:border-primary-tint"
        }`}
      >
        <span>{slotValue}</span>
        {isActive ? <CaretMark /> : null}
      </button>
    );
  };

  return (
    <div
      data-testid="answer-pad"
      className="bg-surface rounded-t-[26px] md:rounded-[32px] border-t md:border border-line shadow-[0_-8px_24px_var(--sheet-shadow)] md:shadow-none px-[14px] pt-[12px] pb-[calc(16px+env(safe-area-inset-bottom))] md:p-6"
    >
      <div className="flex flex-col gap-2 md:gap-3.5">
        {/* Row 1: Live Preview (+ vertical Fraction / Mixed toggle on mobile) */}
        <div className="flex items-stretch gap-2.5 md:flex-col">
          <div
            aria-live="polite"
            aria-atomic="true"
            data-testid="answer-preview"
            className="flex-1 min-h-[104px] md:h-[120px] rounded-[16px] border-2 border-primary bg-surface-2 px-3 py-1 flex items-center justify-center gap-2.5"
          >
            <span className="sr-only">{readablePreview}</span>
            {isSingleMode ? (
              renderSlotBox(
                "single",
                single,
                "Your answer",
                "min-w-[96px] md:min-w-[132px] min-h-[48px] md:h-[64px] px-4 text-[24px] md:text-[34px]",
              )
            ) : (
              <div className="flex items-center justify-center gap-2.5">
                {entryMode === "mixed"
                  ? renderSlotBox(
                      "whole",
                      whole,
                      "Whole number",
                      "min-w-[44px] md:min-w-[56px] min-h-[44px] md:h-[56px] px-2.5 text-[22px] md:text-[30px]",
                    )
                  : null}
                <div className="flex flex-col items-center justify-center">
                  {renderSlotBox(
                    "num",
                    num,
                    "Top number (numerator)",
                    "min-w-[48px] md:min-w-[68px] min-h-[44px] h-[44px] md:h-[44px] px-2 text-[20px] md:text-[26px]",
                  )}
                  <span
                    aria-hidden="true"
                    className="w-12 md:w-16 h-[3px] bg-ink rounded-full my-1"
                  />
                  {renderSlotBox(
                    "den",
                    den,
                    "Bottom number (denominator)",
                    "min-w-[48px] md:min-w-[68px] min-h-[44px] h-[44px] md:h-[44px] px-2 text-[20px] md:text-[26px]",
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Mobile vertical toggle + Desktop horizontal segmented toggle (only for fraction / mixed) */}
          {!isSingleMode ? (
            <div
              role="group"
              aria-label="Answer format"
              className="w-[122px] shrink-0 flex flex-col justify-center gap-1.5 md:w-full md:grid md:grid-cols-2 md:gap-1.5 md:rounded-[12px] md:bg-surface-2 md:p-1"
            >
              <button
                type="button"
                aria-pressed={entryMode === "fraction"}
                onClick={() => handleEntryModeChange("fraction")}
                disabled={disabled}
                className={`min-h-[44px] h-[44px] rounded-[10px] font-body text-[13px] md:text-[14px] font-semibold transition-colors cursor-pointer ui-focus-ring ${
                  entryMode === "fraction"
                    ? "bg-primary text-surface"
                    : "bg-surface-2 md:bg-transparent text-text hover:text-ink"
                }`}
              >
                Fraction
              </button>
              <button
                type="button"
                aria-pressed={entryMode === "mixed"}
                onClick={() => handleEntryModeChange("mixed")}
                disabled={disabled}
                className={`min-h-[44px] h-[44px] rounded-[10px] font-body text-[13px] md:text-[14px] font-semibold transition-colors cursor-pointer ui-focus-ring ${
                  entryMode === "mixed"
                    ? "bg-primary text-surface"
                    : "bg-surface-2 md:bg-transparent text-text hover:text-ink"
                }`}
              >
                Mixed number
              </button>
            </div>
          ) : null}
        </div>

        {/* Keypad Grid (4 columns) */}
        <div className="grid grid-cols-4 gap-2 md:gap-2.5">
          {["1", "2", "3"].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigitPress(digit)}
              disabled={disabled}
              className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key border border-line shadow-[0_2px_0_var(--key-lip)] font-body font-bold text-[24px] text-ink tabular-nums flex items-center justify-center hover:bg-surface-2 active:translate-y-[1px] active:shadow-none cursor-pointer ui-focus-ring"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            aria-label="Delete"
            data-testid="key-delete"
            onClick={handleDeletePress}
            disabled={disabled}
            className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key-tool border border-primary/15 shadow-[0_2px_0_var(--key-lip)] text-primary-deep flex items-center justify-center hover:bg-primary-tint/50 active:translate-y-[1px] active:shadow-none cursor-pointer ui-focus-ring"
          >
            <BackspaceKeyIcon />
          </button>

          {["4", "5", "6"].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigitPress(digit)}
              disabled={disabled}
              className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key border border-line shadow-[0_2px_0_var(--key-lip)] font-body font-bold text-[24px] text-ink tabular-nums flex items-center justify-center hover:bg-surface-2 active:translate-y-[1px] active:shadow-none cursor-pointer ui-focus-ring"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            aria-label="Move to bottom box"
            data-testid="key-to-denom"
            onClick={moveToBottomBox}
            disabled={disabled || isSingleMode}
            className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key-tool border border-primary/15 shadow-[0_2px_0_var(--key-lip)] text-primary-deep flex items-center justify-center hover:bg-primary-tint/50 active:translate-y-[1px] active:shadow-none disabled:opacity-40 cursor-pointer ui-focus-ring"
          >
            <MoveBottomBoxIcon />
          </button>

          {["7", "8", "9"].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigitPress(digit)}
              disabled={disabled}
              className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key border border-line shadow-[0_2px_0_var(--key-lip)] font-body font-bold text-[24px] text-ink tabular-nums flex items-center justify-center hover:bg-surface-2 active:translate-y-[1px] active:shadow-none cursor-pointer ui-focus-ring"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            aria-label="Minus"
            onClick={handleMinusPress}
            disabled={disabled}
            className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key border border-line shadow-[0_2px_0_var(--key-lip)] font-body font-bold text-[24px] text-ink tabular-nums flex items-center justify-center hover:bg-surface-2 active:translate-y-[1px] active:shadow-none cursor-pointer ui-focus-ring"
          >
            -
          </button>

          <button
            type="button"
            aria-label="Decimal point"
            onClick={handleDecimalPress}
            disabled={disabled || !isSingleMode}
            className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key border border-line shadow-[0_2px_0_var(--key-lip)] font-body font-bold text-[24px] text-ink tabular-nums flex items-center justify-center hover:bg-surface-2 active:translate-y-[1px] active:shadow-none disabled:opacity-45 cursor-pointer ui-focus-ring"
          >
            .
          </button>
          <button
            type="button"
            onClick={() => handleDigitPress("0")}
            disabled={disabled}
            className="col-span-2 h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key border border-line shadow-[0_2px_0_var(--key-lip)] font-body font-bold text-[24px] text-ink tabular-nums flex items-center justify-center hover:bg-surface-2 active:translate-y-[1px] active:shadow-none cursor-pointer ui-focus-ring"
          >
            0
          </button>
          <button
            type="button"
            aria-label="Move to top box"
            data-testid="key-to-top"
            onClick={moveToTopBox}
            disabled={disabled || isSingleMode}
            className="h-[48px] md:h-[58px] rounded-[14px] md:rounded-[18px] bg-key-tool border border-primary/15 shadow-[0_2px_0_var(--key-lip)] text-primary-deep flex items-center justify-center hover:bg-primary-tint/50 active:translate-y-[1px] active:shadow-none disabled:opacity-40 cursor-pointer ui-focus-ring"
          >
            <MoveTopBoxIcon />
          </button>
        </div>

        {/* Check button */}
        <Button
          variant="primary"
          size="lg"
          onClick={onSubmit}
          disabled={!canCheck}
          className="w-full md:h-[58px]"
        >
          {isSubmitting ? "Checking..." : "Check"}
        </Button>

        <p className="hidden md:block text-center font-body text-[14px] text-muted leading-[1.4]">
          You can type with your keyboard too. Press / for the bottom number.
        </p>
      </div>
    </div>
  );
}
