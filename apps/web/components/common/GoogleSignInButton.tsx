"use client";

import { useEffect, useRef, useState } from "react";
import type { CalendarDate, GoogleStatusResponse } from "@gaps/contracts";
import { GoogleMark } from "./GoogleMark";
import { LOGIN_COPY } from "./login-helpers";
import { SIGNUP_COPY } from "./signup-helpers";

export interface GoogleSignInButtonProps {
  readonly intent: "signin" | "signup";
  readonly birth?: CalendarDate | null;
  readonly deviceKind?: "personal" | "shared";
  readonly agreed?: boolean;
  readonly privacyVersion?: string;
  readonly termsVersion?: string;
  readonly requiresParentAck?: boolean;
  readonly parentAck?: boolean;
  readonly parentAckMissingMessage?: string;
  readonly showOrDivider?: boolean;
  readonly onErrorMessage: (message: string) => void;
  readonly onUnder18?: () => void;
  readonly onAvailabilityChange?: (enabled: boolean) => void;
  readonly navigate?: (url: string) => void;
  /** Session 10: invite-only sign-up sends the invite or class code; shown when it is refused. */
  readonly inviteCode?: string;
  readonly inviteMissingMessage?: string;
}

function GoogleSpinner() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className="h-5 w-5 shrink-0 animate-spin text-primary motion-reduce:animate-none"
      aria-hidden="true"
    >
      <circle
        cx="10"
        cy="10"
        r="7.5"
        stroke="currentColor"
        strokeOpacity="0.28"
        strokeWidth="2.5"
      />
      <path
        d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Custom light-theme "Continue with Google" button aligned with Google's branding guidelines.
 * Checks `/api/v1/auth/google/status` once on mount and stays hidden while unknown or disabled.
 */
export function GoogleSignInButton({
  intent,
  birth,
  deviceKind = "personal",
  agreed = false,
  privacyVersion,
  termsVersion,
  requiresParentAck = false,
  parentAck = false,
  parentAckMissingMessage,
  showOrDivider = true,
  onErrorMessage,
  onUnder18,
  onAvailabilityChange,
  navigate,
  inviteCode,
  inviteMissingMessage,
}: GoogleSignInButtonProps) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const onAvailabilityRef = useRef(onAvailabilityChange);

  useEffect(() => {
    onAvailabilityRef.current = onAvailabilityChange;
  }, [onAvailabilityChange]);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/auth/google/status")
      .then((res) => (res.ok ? (res.json() as Promise<GoogleStatusResponse>) : null))
      .then((data) => {
        if (!active) return;
        const nextEnabled = data?.enabled === true;
        setEnabled(nextEnabled);
        onAvailabilityRef.current?.(nextEnabled);
      })
      .catch(() => {
        if (!active) return;
        setEnabled(false);
        onAvailabilityRef.current?.(false);
      });

    return () => {
      active = false;
    };
  }, []);

  if (enabled !== true) {
    return null;
  }

  const offlineMessage =
    intent === "signup" ? SIGNUP_COPY.offlineMessage : LOGIN_COPY.offlineMessage;
  const rateLimitMessage =
    intent === "signup" ? SIGNUP_COPY.rateLimitedMessage : LOGIN_COPY.rateLimitedMessage;

  const handleClick = async () => {
    if (isLoading) return;

    if (intent === "signup" && !agreed) {
      onErrorMessage(SIGNUP_COPY.agreeMissing);
      return;
    }

    if (intent === "signup" && requiresParentAck && !parentAck) {
      onErrorMessage(
        parentAckMissingMessage ??
          "A parent or guardian needs to confirm they have read the Privacy Notice.",
      );
      return;
    }

    if (intent === "signup" && !birth) {
      onErrorMessage(SIGNUP_COPY.birthNotReal);
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      onErrorMessage(offlineMessage);
      return;
    }

    setIsLoading(true);
    try {
      const payload =
        intent === "signup"
          ? {
              intent: "signup" as const,
              birthYear: birth!.year,
              birthMonth: birth!.month,
              birthDay: birth!.day,
              agreeToTerms: true as const,
              deviceKind,
              ...(privacyVersion ? { privacyVersion } : {}),
              ...(termsVersion ? { termsVersion } : {}),
              ...(parentAck ? { parentAck: true } : {}),
              ...(inviteCode ? { inviteCode } : {}),
            }
          : {
              intent: "signin" as const,
              deviceKind,
            };

      const res = await fetch("/api/v1/auth/google/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 404) {
        setEnabled(false);
        setIsLoading(false);
        onAvailabilityChange?.(false);
        return;
      }

      if (res.status === 429) {
        setIsLoading(false);
        onErrorMessage(rateLimitMessage);
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: { code?: string; message?: string };
      };

      if (res.status === 403 && data.error?.code === "INVITE_REQUIRED") {
        setIsLoading(false);
        onErrorMessage(inviteMissingMessage ?? LOGIN_COPY.googleNotAvailableMessage);
        return;
      }

      if (res.status === 403 && data.error?.code === "PARENT_CONSENT_REQUIRED") {
        setIsLoading(false);
        onUnder18?.();
        return;
      }

      if (!res.ok || typeof data.url !== "string" || !data.url) {
        setIsLoading(false);
        onErrorMessage(LOGIN_COPY.googleNotAvailableMessage);
        return;
      }

      const go = navigate ?? ((url: string) => window.location.assign(url));
      go(data.url);
    } catch {
      setIsLoading(false);
      onErrorMessage(offlineMessage);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={handleClick}
        disabled={isLoading}
        aria-busy={isLoading}
        data-testid={`google-${intent}-button`}
        className="ui-focus-ring inline-flex min-h-[56px] w-full items-center justify-center gap-3 rounded-[var(--radius-md)] border-2 border-line bg-surface px-5 py-3 font-body text-[17px] font-bold leading-none text-ink shadow-[0_2px_0_var(--line)] transition-colors hover:bg-surface-2 disabled:opacity-75"
      >
        {isLoading ? <GoogleSpinner /> : <GoogleMark />}
        <span>{LOGIN_COPY.googleButtonLabel}</span>
      </button>

      {showOrDivider ? (
        <div className="flex items-center gap-3" aria-hidden="true">
          <div className="h-px flex-1 bg-line" />
          <span className="font-body text-[13px] font-semibold text-muted">
            {LOGIN_COPY.orDividerLabel}
          </span>
          <div className="h-px flex-1 bg-line" />
        </div>
      ) : null}
    </div>
  );
}
