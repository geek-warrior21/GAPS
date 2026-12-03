"use client";

import React, { useEffect, useState } from "react";
import {
  CLASS_JOIN_COPY,
  clearPendingClassCode,
  normalizeClassCodeInput,
  peekPendingClassCode,
  savePendingClassCode,
} from "./class-join-helpers";

/**
 * Optional "Have a class code?" on /signup. The code is only kept in this tab: after sign-up the
 * learner sees the class confirm card and joins with a tap.
 */
export function SignupClassCodeField() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");

  useEffect(() => {
    const pending = peekPendingClassCode();
    if (pending) {
      void Promise.resolve().then(() => {
        setCode(pending);
        setOpen(true);
      });
    }
  }, []);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="signup-class-code-link"
        className="ui-focus-ring min-h-[44px] rounded-[10px] px-3 font-body text-[15px] font-bold text-primary"
      >
        {CLASS_JOIN_COPY.haveCode}
      </button>
    );
  }

  return (
    <div className="w-full text-left">
      <label
        htmlFor="signupClassCode"
        className="mb-1.5 block font-body text-[14px] font-semibold text-text"
      >
        {CLASS_JOIN_COPY.codeLabel}
      </label>
      <input
        id="signupClassCode"
        data-testid="signup-class-code-input"
        value={code}
        onChange={(e) => {
          const next = normalizeClassCodeInput(e.target.value);
          setCode(next);
          if (next.length === 0) clearPendingClassCode();
          else savePendingClassCode(next);
        }}
        aria-describedby="signupClassCodeHint"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={12}
        className="ui-focus-ring h-[52px] w-full max-w-[14rem] rounded-[14px] border-2 border-line bg-surface px-3.5 font-display text-[20px] font-bold tracking-[0.25em] text-ink focus:border-primary"
      />
      <p id="signupClassCodeHint" className="mt-1.5 font-body text-[14px] text-muted">
        {CLASS_JOIN_COPY.signup.codeHint}
      </p>
    </div>
  );
}
