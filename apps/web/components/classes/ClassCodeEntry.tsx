"use client";

import React, { useEffect, useRef, useState } from "react";
import type { ClassJoinResponse, ClassLookupResponse } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import {
  CLASS_JOIN_COPY,
  classJoinErrorCopy,
  fillTemplate,
  isCompleteClassCode,
  normalizeClassCodeInput,
} from "./class-join-helpers";

export interface ClassCodeEntryProps {
  /** A code from a link or from before sign-up: it is looked up, never joined, until the tap. */
  readonly initialCode?: string | null;
  readonly onJoined: (joined: ClassJoinResponse["class"]) => void;
  readonly onNotNow?: () => void;
  /** Hides the heading when the host already shows one. */
  readonly showHeading?: boolean;
}

type Phase =
  | { kind: "entry" }
  | { kind: "looking" }
  | { kind: "confirm"; found: ClassLookupResponse }
  | { kind: "joining"; found: ClassLookupResponse };

async function postCode(
  path: "/api/v1/classes/lookup" | "/api/v1/classes/join",
  code: string,
): Promise<{ ok: true; body: unknown } | { ok: false; code: string | null }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const body: unknown = await res.json().catch(() => null);
    if (res.ok) return { ok: true, body };
    const errorCode =
      body && typeof body === "object" && "error" in body
        ? ((body as { error?: { code?: string } }).error?.code ?? null)
        : null;
    return { ok: false, code: errorCode };
  } catch {
    return { ok: false, code: null };
  }
}

/**
 * Class code > look the class up > confirm card with the class, school and grade > join.
 * Joining only ever happens on the learner's "Join class" tap.
 */
export function ClassCodeEntry({
  initialCode,
  onJoined,
  onNotNow,
  showHeading = true,
}: ClassCodeEntryProps) {
  const [code, setCode] = useState(() => normalizeClassCodeInput(initialCode ?? ""));
  const [phase, setPhase] = useState<Phase>({ kind: "entry" });
  const [message, setMessage] = useState<string | null>(null);
  const autoLooked = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const lookup = async (value: string) => {
    if (!isCompleteClassCode(value)) {
      setMessage(CLASS_JOIN_COPY.errors.codeIncomplete);
      return;
    }
    setMessage(null);
    setPhase({ kind: "looking" });
    const result = await postCode("/api/v1/classes/lookup", value);
    if (result.ok) {
      setPhase({ kind: "confirm", found: result.body as ClassLookupResponse });
      return;
    }
    setPhase({ kind: "entry" });
    setMessage(classJoinErrorCopy(result.code));
  };

  useEffect(() => {
    if (autoLooked.current || !initialCode) return;
    autoLooked.current = true;
    const value = normalizeClassCodeInput(initialCode);
    if (isCompleteClassCode(value)) void Promise.resolve().then(() => lookup(value));
  }, [initialCode]);

  const join = async (found: ClassLookupResponse) => {
    setMessage(null);
    setPhase({ kind: "joining", found });
    const result = await postCode("/api/v1/classes/join", code);
    if (result.ok) {
      onJoined((result.body as ClassJoinResponse).class);
      return;
    }
    if (result.code === "CLASS_NOT_FOUND") {
      setPhase({ kind: "entry" });
    } else {
      setPhase({ kind: "confirm", found });
    }
    setMessage(classJoinErrorCopy(result.code));
  };

  const backToEntry = () => {
    setPhase({ kind: "entry" });
    setMessage(null);
    void Promise.resolve().then(() => inputRef.current?.focus());
  };

  const alert = message ? (
    <p
      role="alert"
      data-testid="class-code-message"
      className="text-sm font-semibold text-orange-ink"
    >
      {message}
    </p>
  ) : null;

  if (phase.kind === "confirm" || phase.kind === "joining") {
    const { found } = phase;
    return (
      <div data-testid="class-confirm-card" className="space-y-4">
        <h2 className="font-display font-bold text-[22px] leading-tight text-ink">
          {CLASS_JOIN_COPY.confirmHeading}
        </h2>
        <div className="rounded-[var(--radius-md)] border-2 border-primary/40 bg-primary-soft/40 p-4 space-y-1">
          <p
            className="font-display font-bold text-[20px] text-ink"
            data-testid="class-confirm-name"
          >
            {found.className}
          </p>
          <p className="text-sm font-semibold text-text" data-testid="class-confirm-school">
            {found.schoolName}
          </p>
          <p className="text-sm text-muted">
            {fillTemplate(CLASS_JOIN_COPY.gradeLine, { grade: found.grade })}
          </p>
        </div>
        <p className="text-sm text-text leading-relaxed" data-testid="class-join-notice">
          {CLASS_JOIN_COPY.notice}
        </p>
        {alert}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            size="lg"
            disabled={phase.kind === "joining"}
            onClick={() => void join(found)}
            data-testid="class-join-button"
          >
            {phase.kind === "joining" ? CLASS_JOIN_COPY.joining : CLASS_JOIN_COPY.joinButton}
          </Button>
          {onNotNow ? (
            <Button
              variant="quiet"
              size="lg"
              disabled={phase.kind === "joining"}
              onClick={onNotNow}
              data-testid="class-not-now"
            >
              {CLASS_JOIN_COPY.notNow}
            </Button>
          ) : null}
          <Button
            variant="text"
            disabled={phase.kind === "joining"}
            onClick={backToEntry}
            data-testid="class-different-code"
          >
            {CLASS_JOIN_COPY.differentCode}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      data-testid="class-code-entry"
      onSubmit={(e) => {
        e.preventDefault();
        void lookup(code);
      }}
    >
      {showHeading ? (
        <div className="space-y-1">
          <h2 className="font-display font-bold text-[22px] leading-tight text-ink">
            {CLASS_JOIN_COPY.entryHeading}
          </h2>
          <p className="text-sm text-muted">{CLASS_JOIN_COPY.entryHint}</p>
        </div>
      ) : null}
      <div>
        <label
          htmlFor="class-code-input"
          className="mb-1.5 block font-body text-[14px] font-semibold text-text"
        >
          {CLASS_JOIN_COPY.codeLabel}
        </label>
        <input
          id="class-code-input"
          ref={inputRef}
          data-testid="class-code-input"
          value={code}
          onChange={(e) => {
            setCode(normalizeClassCodeInput(e.target.value));
            setMessage(null);
          }}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          maxLength={12}
          aria-describedby={message ? "class-code-message" : undefined}
          className="ui-focus-ring h-[56px] w-full max-w-[14rem] rounded-[14px] border-2 border-line bg-surface px-4 font-display text-[24px] font-bold tracking-[0.3em] text-ink focus:border-primary"
        />
      </div>
      {message ? (
        <p
          id="class-code-message"
          role="alert"
          data-testid="class-code-message"
          className="text-sm font-semibold text-orange-ink"
        >
          {message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={phase.kind === "looking"}
          data-testid="class-code-find"
        >
          {phase.kind === "looking" ? CLASS_JOIN_COPY.finding : CLASS_JOIN_COPY.findClass}
        </Button>
        {onNotNow ? (
          <Button variant="quiet" size="lg" onClick={onNotNow} data-testid="class-not-now">
            {CLASS_JOIN_COPY.notNow}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export default ClassCodeEntry;
