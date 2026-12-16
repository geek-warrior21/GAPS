"use client";

import Link from "next/link";
import accountMessages from "@/messages/groups/account.json";
import legalMessages from "@/messages/groups/legal.json";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Mascot } from "@/components/ui/Mascot";
import { GoogleSignInButton } from "@/components/common/GoogleSignInButton";
import {
  LOGIN_COPY,
  type LoginFeedback,
  type LoginMode,
  loginModeFromSearch,
  resolveGoogleLoginFeedback,
  resolveLoginFeedback,
  sanitizePinInput,
} from "@/components/common/login-helpers";

// Only the message groups this file renders (student routes ship only these).
const messages = { account: accountMessages };

const PIN_SLOTS = [0, 1, 2, 3, 4, 5] as const;
const LOGIN_TABS = ["email", "class"] as const;
const FIELD_CLASS =
  "ui-focus-ring h-[52px] w-full min-w-0 rounded-[14px] border-2 border-line bg-surface px-3.5 font-body text-[18px] text-ink placeholder:text-muted/50 focus:border-primary";
const emptySubscribe = () => () => {};
function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function LoginSpinner() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className="h-5 w-5 animate-spin motion-reduce:animate-none"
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

export default function StudentLoginPage() {
  const router = useRouter();
  const hydrated = useIsHydrated();
  // The address can ask for the class-code tab (?tab=class); email is the default.
  const search = useSyncExternalStore(
    emptySubscribe,
    () => window.location.search,
    () => "",
  );
  const [chosenMode, setChosenMode] = useState<LoginMode | null>(null);
  const mode: LoginMode = chosenMode ?? loginModeFromSearch(search);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [pinFocused, setPinFocused] = useState(false);
  const [pinCaret, setPinCaret] = useState(0);
  const [isPersonalDevice, setIsPersonalDevice] = useState(true);
  const [feedback, setFeedback] = useState<LoginFeedback | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [demoAdminAvailable, setDemoAdminAvailable] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [privacyContactEmail, setPrivacyContactEmail] = useState<string | null>(null);
  const pinInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;

    void Promise.resolve().then(() => {
      if (!active) return;
      const url = new URL(window.location.href);
      if (url.searchParams.has("google")) {
        const googleNotice = resolveGoogleLoginFeedback(url.search);
        url.searchParams.delete("google");
        const cleaned = url.searchParams.toString();
        window.history.replaceState(
          null,
          "",
          cleaned ? `${url.pathname}?${cleaned}` : url.pathname,
        );
        if (googleNotice) {
          setFeedback(googleNotice);
        }
      }
      // G3 (E4.3): after asking for deletion the learner is signed out and lands here.
      if (url.searchParams.get("account") === "deletion_scheduled") {
        setFeedback({ kind: "google_notice", message: messages.account.delete.scheduled });
      }
    });

    const syncOnlineStatus = () => {
      if (!active) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setFeedback(resolveLoginFeedback({ networkOffline: true }));
      } else {
        setFeedback((prev) => (prev?.kind === "offline" ? null : prev));
      }
    };

    syncOnlineStatus();
    window.addEventListener("offline", syncOnlineStatus);
    window.addEventListener("online", syncOnlineStatus);

    fetch("/api/v1/auth/demo-admin-login")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { available?: boolean } | null) => {
        if (active && data?.available) {
          setDemoAdminAvailable(true);
        }
      })
      .catch(() => {
        // Endpoint returns 404 when dev preview tools are disabled
      });

    fetch("/api/v1/auth/signup/policy")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { privacyContactEmail?: string | null } | null) => {
        if (active && data?.privacyContactEmail) {
          setPrivacyContactEmail(data.privacyContactEmail);
        }
      })
      .catch(() => {
        // Non-blocking policy lookup
      });

    return () => {
      active = false;
      window.removeEventListener("offline", syncOnlineStatus);
      window.removeEventListener("online", syncOnlineStatus);
    };
  }, []);

  const syncPinCaretFromElement = (el: HTMLInputElement | null, lengthFallback: number) => {
    if (!el) {
      setPinCaret(Math.min(lengthFallback, 5));
      return;
    }
    const pos = el.selectionStart ?? lengthFallback;
    setPinCaret(Math.max(0, Math.min(pos, 5)));
  };

  const handlePinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = sanitizePinInput(e.target.value);
    setPin(digits);
    setFeedback((prev) => (prev?.kind === "wrong_details" ? null : prev));
    setPinCaret(Math.min(digits.length, 5));
  };

  const handlePinPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const raw = e.clipboardData.getData("text");
    const el = e.currentTarget;
    const start = el.selectionStart ?? pin.length;
    const end = el.selectionEnd ?? pin.length;
    const merged = sanitizePinInput(`${pin.slice(0, start)}${raw}${pin.slice(end)}`);
    setPin(merged);
    setFeedback((prev) => (prev?.kind === "wrong_details" ? null : prev));
    setPinCaret(Math.min(merged.length, 5));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setFeedback(resolveLoginFeedback({ networkOffline: true }));
      return;
    }

    if (!joinCode.trim() || !username.trim() || pin.length !== 6) {
      setFeedback(resolveLoginFeedback({ status: 401 }));
      return;
    }

    setFeedback(null);
    setIsLoading(true);

    try {
      const res = await fetch("/api/v1/auth/student-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          joinCode: joinCode.trim().toUpperCase(),
          username: username.trim().toLowerCase(),
          pin,
          deviceKind: isPersonalDevice ? "personal" : "shared",
        }),
      });

      if (!res.ok) {
        setFeedback(resolveLoginFeedback({ status: res.status }));
        setIsLoading(false);
        return;
      }

      let nextPath = "/home";
      try {
        const meRes = await fetch("/api/v1/me");
        if (meRes.ok) {
          const meData = (await meRes.json()) as {
            user?: { role?: string; onboardedAt?: string | null; status?: string };
          };
          if (meData.user?.status === "deletion_pending") {
            nextPath = "/account/restore";
          } else if (meData.user?.role === "student" && meData.user.onboardedAt === null) {
            nextPath = "/welcome";
          }
        }
      } catch {
        // Fallback to /home (which also redirects un-onboarded learners to /welcome)
      }

      router.push(nextPath);
      router.refresh();
    } catch {
      setFeedback(resolveLoginFeedback({ networkOffline: true }));
      setIsLoading(false);
    }
  };

  const selectMode = (next: LoginMode) => {
    setChosenMode(next);
    setFeedback((prev) => (prev?.kind === "offline" ? prev : null));
    window.history.replaceState(null, "", next === "class" ? "/login?tab=class" : "/login");
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setFeedback(resolveLoginFeedback({ networkOffline: true }));
      return;
    }

    if (!email.trim() || !password) {
      setFeedback(resolveLoginFeedback({ status: 401, mode: "email" }));
      return;
    }

    setFeedback(null);
    setIsLoading(true);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          deviceKind: isPersonalDevice ? "personal" : "shared",
        }),
      });

      if (!res.ok) {
        setFeedback(resolveLoginFeedback({ status: res.status, mode: "email" }));
        setIsLoading(false);
        return;
      }

      let nextPath = "/home";
      try {
        const meRes = await fetch("/api/v1/me");
        if (meRes.ok) {
          const meData = (await meRes.json()) as {
            user?: { role?: string; onboardedAt?: string | null };
          };
          if (meData.user?.role === "student" && meData.user.onboardedAt === null) {
            nextPath = "/welcome";
          }
        }
      } catch {
        // Fallback to /home (which also redirects un-onboarded learners to /welcome)
      }

      router.push(nextPath);
      router.refresh();
    } catch {
      setFeedback(resolveLoginFeedback({ networkOffline: true }));
      setIsLoading(false);
    }
  };

  const handleDemoAdminLogin = async () => {
    if (isLoading) return;
    setFeedback(null);
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/demo-admin-login", {
        method: "POST",
      });
      if (!res.ok) {
        setFeedback(resolveLoginFeedback({ status: res.status }));
        setIsLoading(false);
        return;
      }
      router.push("/console/plans");
      router.refresh();
    } catch {
      setFeedback(resolveLoginFeedback({ networkOffline: true }));
      setIsLoading(false);
    }
  };

  const isLocked = feedback?.kind === "locked";
  // Feedback / Locked / Offline banner, shared by both sign-in tabs.
  const feedbackBanner = feedback ? (
    <div
      role="alert"
      className="flex items-center gap-3 rounded-[14px] border-2 border-feedback-line bg-feedback-bg px-3.5 py-3 font-body text-[15px] font-semibold leading-[1.35] text-orange-ink"
    >
      {feedback.kind === "locked" ? (
        <div className="shrink-0" aria-hidden="true">
          <Mascot mood="thinking" size={40} />
        </div>
      ) : null}
      <p>{feedback.message}</p>
    </div>
  ) : null;
  const activeBox = pinFocused ? Math.min(pinCaret, Math.min(pin.length, 5)) : -1;

  return (
    <main className="min-h-screen bg-ground paper flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-[420px]">
        {/* Welcome Block */}
        <header className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-4 flex h-24 w-24 items-center justify-center rounded-full bg-tangerine-soft shadow-[0_0_0_8px_var(--tangerine-halo)]"
            aria-hidden="true"
          >
            <Mascot mood={isLocked ? "thinking" : "happy"} size={76} />
          </div>

          <p className="font-display font-extrabold text-[30px] leading-none tracking-[-0.02em] text-primary">
            {LOGIN_COPY.wordmark}
          </p>

          <h1 className="mt-2 font-display font-bold text-[28px] leading-[1.15] text-ink">
            {mode === "email" ? LOGIN_COPY.emailHeading : LOGIN_COPY.heading}
          </h1>

          <p className="mt-1.5 font-body text-[17px] leading-[1.45] text-muted">
            {mode === "email" ? LOGIN_COPY.emailSubheading : LOGIN_COPY.subheading}
          </p>
        </header>

        <div
          role="tablist"
          aria-label={LOGIN_COPY.tabListLabel}
          className="mb-4 grid grid-cols-2 gap-1 rounded-[16px] bg-surface p-1 shadow-[0_2px_0_var(--line)]"
        >
          {LOGIN_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`login-tab-${tab}`}
              aria-selected={mode === tab}
              aria-controls="login-panel"
              data-testid={`login-tab-${tab}`}
              onClick={() => selectMode(tab)}
              className={[
                "ui-focus-ring min-h-[44px] rounded-[12px] font-body text-[16px] font-bold",
                mode === tab
                  ? "bg-primary text-surface"
                  : "text-primary-deep hover:bg-primary-soft",
              ].join(" ")}
            >
              {tab === "email" ? LOGIN_COPY.emailTabLabel : LOGIN_COPY.classTabLabel}
            </button>
          ))}
        </div>

        {/* Login Card */}
        <div
          role="tabpanel"
          id="login-panel"
          aria-labelledby={`login-tab-${mode}`}
          className="w-full rounded-[32px] bg-surface px-5 py-[22px] shadow-[0_2px_0_var(--line),0_16px_40px_var(--card-shadow)]"
        >
          {mode === "email" ? (
            <div className="flex flex-col gap-4">
              <GoogleSignInButton
                intent="signin"
                deviceKind={isPersonalDevice ? "personal" : "shared"}
                onErrorMessage={(message) => setFeedback({ kind: "google_notice", message })}
                onAvailabilityChange={setGoogleAvailable}
              />

              <form onSubmit={handleEmailSubmit} className="flex flex-col gap-4" noValidate>
                <div>
                  <label
                    htmlFor="email"
                    className="mb-1.5 block font-body text-[14px] font-semibold text-text"
                  >
                    {LOGIN_COPY.emailLabel}
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setFeedback((prev) => (prev?.kind === "wrong_details" ? null : prev));
                    }}
                    placeholder={LOGIN_COPY.emailPlaceholder}
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    className={FIELD_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="password"
                    className="mb-1.5 block font-body text-[14px] font-semibold text-text"
                  >
                    {LOGIN_COPY.passwordLabel}
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setFeedback((prev) => (prev?.kind === "wrong_details" ? null : prev));
                      }}
                      autoComplete="current-password"
                      required
                      className={`${FIELD_CLASS} pr-20`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-pressed={showPassword}
                      className="ui-focus-ring absolute right-2 top-1/2 min-h-[44px] -translate-y-1/2 rounded-[10px] px-3 font-body text-[15px] font-bold text-primary"
                    >
                      {showPassword ? LOGIN_COPY.hidePasswordLabel : LOGIN_COPY.showPasswordLabel}
                    </button>
                  </div>
                </div>

                <label
                  htmlFor="personalDevice"
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 select-none"
                >
                  <input
                    id="personalDevice"
                    type="checkbox"
                    checked={isPersonalDevice}
                    onChange={(e) => setIsPersonalDevice(e.target.checked)}
                    className="ui-focus-ring h-[22px] w-[22px] shrink-0 rounded-[6px] border-2 border-line accent-primary"
                  />
                  <span className="font-body text-[15px] leading-[1.35] text-text">
                    {LOGIN_COPY.personalDeviceLabel}
                  </span>
                </label>

                {feedbackBanner}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={!hydrated || isLoading}
                  aria-busy={isLoading}
                  data-hydrated={hydrated ? "true" : "false"}
                  leadingIcon={isLoading ? <LoginSpinner /> : undefined}
                  className="w-full"
                >
                  {LOGIN_COPY.submitLabel}
                </Button>
              </form>

              {googleAvailable ? (
                <p className="text-center font-body text-[14px] leading-[1.4] text-muted">
                  {LOGIN_COPY.googleSignedUpHint}
                </p>
              ) : null}
              <p
                className="text-center font-body text-[13px] leading-[1.4] text-muted"
                data-testid="login-forgot-password"
              >
                {privacyContactEmail
                  ? legalMessages.forgotPasswordWithEmail.replace("{email}", privacyContactEmail)
                  : legalMessages.forgotPasswordFallback}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="joinCode"
                    className="mb-1.5 block font-body text-[14px] font-semibold text-text"
                  >
                    {LOGIN_COPY.classCodeLabel}
                  </label>
                  <input
                    id="joinCode"
                    name="joinCode"
                    type="text"
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.toUpperCase());
                      setFeedback((prev) => (prev?.kind === "wrong_details" ? null : prev));
                    }}
                    placeholder={LOGIN_COPY.classCodePlaceholder}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    required
                    className="ui-focus-ring h-[52px] w-full min-w-0 rounded-[14px] border-2 border-line bg-surface px-3.5 font-body text-[18px] tracking-[2px] text-ink placeholder:tracking-[2px] placeholder:text-muted/50 focus:border-primary"
                  />
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="username"
                    className="mb-1.5 block font-body text-[14px] font-semibold text-text"
                  >
                    {LOGIN_COPY.nameLabel}
                  </label>
                  <input
                    id="username"
                    name="username"
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setFeedback((prev) => (prev?.kind === "wrong_details" ? null : prev));
                    }}
                    placeholder={LOGIN_COPY.namePlaceholder}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    className="ui-focus-ring h-[52px] w-full min-w-0 rounded-[14px] border-2 border-line bg-surface px-3.5 font-body text-[18px] text-ink placeholder:text-muted/50 focus:border-primary"
                  />
                </div>
              </div>

              {/* 6-digit PIN */}
              <div>
                <label
                  htmlFor="pin"
                  className="mb-1.5 block font-body text-[14px] font-semibold text-text"
                >
                  {LOGIN_COPY.pinLabel}
                </label>

                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="flex w-full items-center justify-between gap-1.5 min-[360px]:gap-2"
                  >
                    {PIN_SLOTS.map((slot) => {
                      const isFilled = Boolean(pin[slot]);
                      const isActive = activeBox === slot;

                      return (
                        <div
                          key={slot}
                          className={[
                            "flex h-[54px] max-w-[44px] flex-1 min-w-0 items-center justify-center rounded-[12px] border-2 bg-surface transition-[border-color,box-shadow]",
                            isActive
                              ? "border-primary shadow-[0_0_0_4px_var(--primary-tint)]"
                              : isFilled
                                ? "border-[var(--pin-filled-border)]"
                                : "border-line",
                          ].join(" ")}
                        >
                          {isFilled ? (
                            <span className="h-3 w-3 rounded-full bg-ink" />
                          ) : isActive ? (
                            <span className="h-6 w-[2px] rounded-full bg-primary animate-pulse motion-reduce:animate-none" />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  <input
                    ref={pinInputRef}
                    id="pin"
                    name="pin"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    autoComplete="off"
                    aria-label={LOGIN_COPY.pinAriaLabel}
                    required
                    value={pin}
                    onFocus={() => {
                      setPinFocused(true);
                      syncPinCaretFromElement(pinInputRef.current, pin.length);
                    }}
                    onBlur={() => setPinFocused(false)}
                    onChange={handlePinChange}
                    onPaste={handlePinPaste}
                    onClick={() => syncPinCaretFromElement(pinInputRef.current, pin.length)}
                    onKeyUp={() => syncPinCaretFromElement(pinInputRef.current, pin.length)}
                    onSelect={() => syncPinCaretFromElement(pinInputRef.current, pin.length)}
                    className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
                  />
                </div>
              </div>

              {/* Personal phone checkbox */}
              <label
                htmlFor="personalDevice"
                className="flex min-h-[44px] cursor-pointer items-center gap-3 select-none"
              >
                <input
                  id="personalDevice"
                  type="checkbox"
                  checked={isPersonalDevice}
                  onChange={(e) => setIsPersonalDevice(e.target.checked)}
                  className="ui-focus-ring h-[22px] w-[22px] shrink-0 rounded-[6px] border-2 border-line accent-primary"
                />
                <span className="font-body text-[15px] leading-[1.35] text-text">
                  {LOGIN_COPY.personalDeviceLabel}
                </span>
              </label>

              {feedbackBanner}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={!hydrated || isLoading}
                aria-busy={isLoading}
                data-hydrated={hydrated ? "true" : "false"}
                leadingIcon={isLoading ? <LoginSpinner /> : undefined}
                className="w-full"
              >
                {LOGIN_COPY.submitLabel}
              </Button>
            </form>
          )}
        </div>

        {mode === "email" ? (
          <p className="mt-5 text-center font-body text-[15px] leading-[1.4] text-muted">
            {LOGIN_COPY.newHerePrompt}{" "}
            <Link href="/signup" className="ui-focus-ring rounded-[6px] font-bold text-primary">
              {LOGIN_COPY.createAccountLink}
            </Link>
          </p>
        ) : (
          <p className="mt-5 text-center font-body text-[15px] leading-[1.4] text-muted">
            {LOGIN_COPY.helpText}
          </p>
        )}

        {demoAdminAvailable ? (
          <div className="mt-3 flex justify-center">
            <Button
              variant="text"
              type="button"
              onClick={handleDemoAdminLogin}
              disabled={isLoading}
              data-testid="quick-login-staff-admin"
            >
              Staff Admin (Dev Preview)
            </Button>
          </div>
        ) : null}
        <footer className="mt-4 flex flex-wrap justify-center gap-2 font-body text-[14px] font-semibold text-muted">
          <Link
            href="/privacy"
            className="ui-focus-ring inline-flex min-h-[44px] items-center px-2 rounded-[6px] hover:text-primary underline"
          >
            {legalMessages.privacyLink}
          </Link>
          <Link
            href="/terms"
            className="ui-focus-ring inline-flex min-h-[44px] items-center px-2 rounded-[6px] hover:text-primary underline"
          >
            {legalMessages.termsLink}
          </Link>
        </footer>
      </div>
    </main>
  );
}
