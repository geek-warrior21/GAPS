"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
// Zod-free subpath: the schema library stays off this route's first load (Session 10).
import {
  DEFAULT_PRIVACY_VERSION,
  DEFAULT_TERMS_VERSION,
  readPilotParentAckFromPolicy,
  readPrivacyVersionFromPolicy,
  readSignupAgePolicy,
  readSignupMode,
  readTermsVersionFromPolicy,
  type CalendarDate,
  type SignupAgePolicy,
  type SignupMode,
} from "@gaps/contracts/age";
import legalMessages from "@/messages/groups/legal.json";
import signupInviteMessages from "@/messages/groups/signupInvite.json";
import { Button } from "@/components/ui/Button";
import { Mascot } from "@/components/ui/Mascot";
import { GoogleSignInButton } from "@/components/common/GoogleSignInButton";

import {
  MONTH_NAMES,
  SIGNUP_COPY,
  birthYearOptions,
  checkBirthDate,
  firstDetailsProblem,
  getSignupNoticeBody,
  resolveGoogleSignupBanner,
  resolveSignupOutcome,
} from "@/components/common/signup-helpers";

type Step = "birth" | "under_18" | "details";

const INVITE = signupInviteMessages;
/** Class codes are 6 characters; staff invite codes 10 (Session 10). */
const CLASS_CODE_CHARS = 6;

// "Have a class code?" loads as its own small chunk after the page.
const SignupClassCodeField = dynamic(
  () => import("@/components/classes/SignupClassCodeField").then((m) => m.SignupClassCodeField),
  { ssr: false, loading: () => <div className="min-h-[44px]" /> },
);

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const FIELD_CLASS =
  "ui-focus-ring h-[52px] w-full min-w-0 rounded-[14px] border-2 border-line bg-surface px-3.5 font-body text-[18px] text-ink placeholder:text-muted/50 focus:border-primary";
const LABEL_CLASS = "mb-1.5 block font-body text-[14px] font-semibold text-text";
const LINK_BUTTON_CLASS =
  "inline-flex min-h-[56px] w-full items-center justify-center rounded-[var(--radius-md)] bg-primary px-7 py-3 font-body text-[19px] font-bold leading-none text-surface ui-btn-primary";

export default function SignupPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("birth");
  const [policy, setPolicy] = useState<SignupAgePolicy | null>(null);
  const [signupMode, setSignupMode] = useState<SignupMode | null>(null);
  const [schoolFeaturesEnabled, setSchoolFeaturesEnabled] = useState(true);
  const [pilotMinAge, setPilotMinAge] = useState<number | null>(null);
  const [privacyVersion, setPrivacyVersion] = useState<string>(DEFAULT_PRIVACY_VERSION);
  const [termsVersion, setTermsVersion] = useState<string>(DEFAULT_TERMS_VERSION);
  const [pilotParentAck, setPilotParentAck] = useState<boolean>(true);
  const [inviteCode, setInviteCode] = useState("");
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [birth, setBirth] = useState<CalendarDate | null>(null);
  const [isMinorSignup, setIsMinorSignup] = useState<boolean>(false);
  const [parentAck, setParentAck] = useState<boolean>(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [agree, setAgree] = useState(false);
  const [isPersonalDevice, setIsPersonalDevice] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [offerSignIn, setOfferSignIn] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const years = useMemo(() => birthYearOptions(), []);

  // Someone already signed in goes straight to their dashboard.
  useEffect(() => {
    let active = true;

    void Promise.resolve().then(() => {
      if (!active) return;
      const url = new URL(window.location.href);
      // Session 10 / Pilot: an invite link (/signup?invite=CODE) fills the code in (supports 128-bit tokens).
      const invited = url.searchParams.get("invite");
      if (invited) setInviteCode(invited.slice(0, 64));
      else
        void import("@/components/classes/class-join-helpers").then((m) => {
          const pending = m.peekPendingClassCode();
          if (active && pending) setInviteCode((current) => current || pending);
        });
      if (url.searchParams.has("google")) {
        const googleBanner =
          url.searchParams.get("google") === "invite_needed"
            ? INVITE.googleNeeded
            : resolveGoogleSignupBanner(url.search);
        url.searchParams.delete("google");
        const cleaned = url.searchParams.toString();
        window.history.replaceState(
          null,
          "",
          cleaned ? `${url.pathname}?${cleaned}` : url.pathname,
        );
        if (googleBanner) {
          setMessage(googleBanner);
        }
      }
    });

    fetch("/api/v1/me")
      .then(async (res) => {
        if (!active || !res.ok) return;
        const me = (await res.json().catch(() => null)) as {
          user?: { role?: string; onboardedAt?: string | null };
        } | null;
        if (!active) return;
        const target =
          me?.user?.role === "student" && me.user.onboardedAt === null ? "/welcome" : "/home";
        router.replace(target);
      })
      .catch(() => {});

    fetch("/api/v1/auth/signup/policy")
      .then(async (res) => {
        if (!res.ok) return null;
        const schoolHeader = res.headers.get("X-Gaps-School-Features");
        const minAgeHeader = res.headers.get("X-Gaps-Pilot-Min-Age");
        if (active && schoolHeader !== null) {
          setSchoolFeaturesEnabled(schoolHeader !== "0");
        }
        if (active && minAgeHeader !== null) {
          const parsed = Number.parseInt(minAgeHeader, 10);
          if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 18) setPilotMinAge(parsed);
        }
        return (await res.json().catch(() => null)) as unknown;
      })
      .catch(() => null)
      .then((body) => {
        if (!active) return;
        // Both fail closed: adult_only, and invite-only.
        setPolicy(readSignupAgePolicy(body));
        setSignupMode(readSignupMode(body));
        setPrivacyVersion(readPrivacyVersionFromPolicy(body));
        setTermsVersion(readTermsVersionFromPolicy(body));
        setPilotParentAck(readPilotParentAckFromPolicy(body));
      });
    return () => {
      active = false;
    };
  }, [router]);

  const showMessage = (text: string | null, withSignIn = false) => {
    setMessage(text);
    setOfferSignIn(withSignIn);
  };

  const handleBirthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (policy === null) return;
    const check = checkBirthDate(day, month, year, undefined, policy);
    if (check.kind === "incomplete") return showMessage(SIGNUP_COPY.birthIncomplete);
    if (check.kind === "not_real") return showMessage(SIGNUP_COPY.birthNotReal);
    showMessage(null);
    if (check.kind === "under_18") {
      // Nothing about a younger learner leaves the device.
      setDay("");
      setMonth("");
      setYear("");
      setStep("under_18");
      return;
    }
    if (pilotMinAge !== null && (signupMode === "invite" || inviteCode.trim().length > 0)) {
      const now = new Date();
      let age = now.getFullYear() - check.birth.year;
      if (
        now.getMonth() + 1 < check.birth.month ||
        (now.getMonth() + 1 === check.birth.month && now.getDate() < check.birth.day)
      ) {
        age -= 1;
      }
      if (age < pilotMinAge) {
        setDay("");
        setMonth("");
        setYear("");
        setStep("under_18");
        return;
      }
    }
    setBirth(check.birth);
    setIsMinorSignup(check.isMinor);
    setParentAck(false);
    setStep("details");
  };

  const handleDetailsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || !birth) return;
    const problem = firstDetailsProblem({ displayName, email, password, agreeToTerms: agree });
    if (problem) return showMessage(problem);
    if (isMinorSignup && pilotParentAck && !parentAck) {
      return showMessage(legalMessages.reacceptError);
    }
    const code = inviteCode.trim();
    if (signupMode !== "open" && !code) return showMessage(INVITE.missing);
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return showMessage(SIGNUP_COPY.offlineMessage);
    }

    showMessage(null);
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: email.trim(),
          password,
          birthYear: birth.year,
          birthMonth: birth.month,
          birthDay: birth.day,
          agreeToTerms: true,
          deviceKind: isPersonalDevice ? "personal" : "shared",
          privacyVersion,
          termsVersion,
          ...(isMinorSignup && pilotParentAck && parentAck ? { parentAck: true } : {}),
          ...(signupMode !== "open" && code ? { inviteCode: code } : {}),
        }),
      });
      const data =
        res.status === 201
          ? null
          : ((await res.json().catch(() => null)) as {
              error?: { code?: string; message?: string };
            } | null);
      const outcome = resolveSignupOutcome(res.status, data?.error);
      if (outcome.kind === "created") {
        // A class code let them in: offer to join that class next, as the class-code field does.
        if (signupMode !== "open" && code.replace(/[\s-]/g, "").length === CLASS_CODE_CHARS) {
          const helpers = await import("@/components/classes/class-join-helpers");
          helpers.savePendingClassCode(code);
        }
        router.push("/welcome");
        router.refresh();
        return;
      }
      setIsLoading(false);
      if (outcome.kind === "under_18") {
        setStep("under_18");
        return;
      }
      showMessage(outcome.message, Boolean(outcome.offerSignIn));
    } catch {
      setIsLoading(false);
      showMessage(SIGNUP_COPY.offlineMessage);
    }
  };

  const heading =
    step === "birth"
      ? SIGNUP_COPY.birthHeading
      : step === "under_18"
        ? SIGNUP_COPY.parentHeading
        : SIGNUP_COPY.detailsHeading;
  const subheading =
    step === "birth"
      ? SIGNUP_COPY.birthSubheading
      : step === "details"
        ? SIGNUP_COPY.detailsSubheading
        : null;

  const alert = message ? (
    <div
      role="alert"
      className="flex flex-col gap-1 rounded-[14px] border-2 border-feedback-line bg-feedback-bg px-3.5 py-3 font-body text-[15px] font-semibold leading-[1.35] text-orange-ink"
    >
      <p>{message}</p>
      {offerSignIn ? (
        <Link
          href="/login"
          className="ui-focus-ring w-fit rounded-[6px] text-primary-deep underline"
        >
          {SIGNUP_COPY.signInLink}
        </Link>
      ) : null}
    </div>
  ) : null;

  return (
    <main className="min-h-screen bg-ground paper flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-[420px]">
        <header className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-4 flex h-24 w-24 items-center justify-center rounded-full bg-tangerine-soft shadow-[0_0_0_8px_var(--tangerine-halo)]"
            aria-hidden="true"
          >
            <Mascot mood={step === "under_18" ? "thinking" : "happy"} size={76} />
          </div>
          <p className="font-display font-extrabold text-[30px] leading-none tracking-[-0.02em] text-primary">
            {SIGNUP_COPY.wordmark}
          </p>
          <h1 className="mt-2 font-display font-bold text-[28px] leading-[1.15] text-ink">
            {heading}
          </h1>
          {subheading ? (
            <p className="mt-1.5 font-body text-[17px] leading-[1.45] text-muted">{subheading}</p>
          ) : null}
        </header>

        <div className="w-full rounded-[32px] bg-surface px-5 py-[22px] shadow-[0_2px_0_var(--line),0_16px_40px_var(--card-shadow)]">
          {step === "birth" ? (
            <form onSubmit={handleBirthSubmit} className="flex flex-col gap-4" noValidate>
              <fieldset>
                <legend className="sr-only">{SIGNUP_COPY.birthLegend}</legend>
                <div className="grid grid-cols-[1fr_1.6fr_1.3fr] gap-2">
                  <div className="min-w-0">
                    <label htmlFor="birthDay" className={LABEL_CLASS}>
                      {SIGNUP_COPY.dayLabel}
                    </label>
                    <select
                      id="birthDay"
                      value={day}
                      onChange={(e) => setDay(e.target.value)}
                      autoComplete="bday-day"
                      className={FIELD_CLASS}
                    >
                      <option value="">–</option>
                      {DAYS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="birthMonth" className={LABEL_CLASS}>
                      {SIGNUP_COPY.monthLabel}
                    </label>
                    <select
                      id="birthMonth"
                      value={month}
                      onChange={(e) => setMonth(e.target.value)}
                      autoComplete="bday-month"
                      className={FIELD_CLASS}
                    >
                      <option value="">–</option>
                      {MONTH_NAMES.map((name, i) => (
                        <option key={name} value={i + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="birthYear" className={LABEL_CLASS}>
                      {SIGNUP_COPY.yearLabel}
                    </label>
                    <select
                      id="birthYear"
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      autoComplete="bday-year"
                      className={FIELD_CLASS}
                    >
                      <option value="">–</option>
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </fieldset>
              {alert}
              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={policy === null}
                className="w-full"
              >
                {SIGNUP_COPY.continueLabel}
              </Button>
            </form>
          ) : null}

          {step === "under_18" ? (
            <div className="flex flex-col gap-4">
              <p className="font-body text-[17px] leading-[1.45] text-text">
                {SIGNUP_COPY.parentBody}
              </p>
              <p className="font-body text-[17px] leading-[1.45] text-text">
                {SIGNUP_COPY.parentClassCode}
              </p>
              <Link href="/login?tab=class" className={LINK_BUTTON_CLASS}>
                {SIGNUP_COPY.parentClassCodeButton}
              </Link>
            </div>
          ) : null}

          {step === "details" ? (
            <div className="flex flex-col gap-4">
              {signupMode !== "open" ? (
                <div>
                  <label htmlFor="inviteCode" className={LABEL_CLASS}>
                    {INVITE.label}
                  </label>
                  <input
                    id="inviteCode"
                    data-testid="signup-invite-code"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.slice(0, 64))}
                    aria-describedby="inviteCodeHint"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={64}
                    className={`${FIELD_CLASS} font-display font-bold tracking-[0.15em]`}
                  />
                  <p id="inviteCodeHint" className="mt-1.5 font-body text-[14px] text-muted">
                    {INVITE.hint}
                  </p>
                </div>
              ) : null}
              <section
                aria-labelledby="noticeHeading"
                className="rounded-[14px] border-2 border-line bg-surface-2 px-3.5 py-3"
              >
                <h2 id="noticeHeading" className="font-body text-[15px] font-bold text-ink">
                  {SIGNUP_COPY.noticeHeading}
                </h2>
                <p className="mt-1 font-body text-[15px] leading-[1.4] text-text">
                  {getSignupNoticeBody(policy ?? "adult_only")}
                </p>
                <div className="mt-2 flex flex-wrap gap-3 font-body text-[14px] font-bold text-primary">
                  <Link
                    href="/privacy"
                    target="_blank"
                    className="ui-focus-ring rounded-[6px] underline"
                  >
                    {legalMessages.privacyLink}
                  </Link>
                  <Link
                    href="/terms"
                    target="_blank"
                    className="ui-focus-ring rounded-[6px] underline"
                  >
                    {legalMessages.termsLink}
                  </Link>
                </div>
                <label
                  htmlFor="agree"
                  className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-3 select-none"
                >
                  <input
                    id="agree"
                    type="checkbox"
                    checked={agree}
                    onChange={(e) => {
                      setAgree(e.target.checked);
                      if (e.target.checked && message === SIGNUP_COPY.agreeMissing) {
                        showMessage(null);
                      }
                    }}
                    className="ui-focus-ring h-[22px] w-[22px] shrink-0 rounded-[6px] border-2 border-line accent-primary"
                  />
                  <span className="font-body text-[15px] leading-[1.35] text-text">
                    {SIGNUP_COPY.agreeLabel}
                  </span>
                </label>
              </section>

              {isMinorSignup && pilotParentAck ? (
                <section
                  aria-labelledby="parentAckHeading"
                  className="rounded-[14px] border-2 border-line bg-surface-2 px-3.5 py-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 id="parentAckHeading" className="font-body text-[15px] font-bold text-ink">
                      {legalMessages.reacceptParentBoxTitle}
                    </h2>
                    <Link
                      href="/privacy"
                      target="_blank"
                      className="ui-focus-ring rounded-[6px] font-body text-[13px] font-bold text-primary underline"
                    >
                      {legalMessages.privacyLink}
                    </Link>
                  </div>
                  <label
                    htmlFor="parentAck"
                    className="flex min-h-[44px] cursor-pointer items-start gap-3 select-none"
                  >
                    <input
                      id="parentAck"
                      type="checkbox"
                      checked={parentAck}
                      onChange={(e) => {
                        setParentAck(e.target.checked);
                        if (e.target.checked && message === legalMessages.reacceptError) {
                          showMessage(null);
                        }
                      }}
                      className="ui-focus-ring mt-0.5 h-[22px] w-[22px] shrink-0 rounded-[6px] border-2 border-line accent-primary"
                    />
                    <span className="font-body text-[15px] leading-[1.35] text-text">
                      {legalMessages.reacceptParentAck}
                    </span>
                  </label>
                </section>
              ) : null}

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
                  {SIGNUP_COPY.personalDeviceLabel}
                </span>
              </label>

              {alert}

              <GoogleSignInButton
                intent="signup"
                birth={birth}
                deviceKind={isPersonalDevice ? "personal" : "shared"}
                agreed={agree}
                privacyVersion={privacyVersion}
                termsVersion={termsVersion}
                requiresParentAck={isMinorSignup && pilotParentAck}
                parentAck={parentAck}
                parentAckMissingMessage={legalMessages.reacceptError}
                {...(signupMode !== "open" ? { inviteCode: inviteCode.trim() } : {})}
                inviteMissingMessage={INVITE.googleNeeded}
                onErrorMessage={(msg) => showMessage(msg)}
                onUnder18={() => {
                  setDay("");
                  setMonth("");
                  setYear("");
                  setBirth(null);
                  setStep("under_18");
                }}
              />

              <form onSubmit={handleDetailsSubmit} className="flex flex-col gap-4" noValidate>
                <div>
                  <label htmlFor="displayName" className={LABEL_CLASS}>
                    {SIGNUP_COPY.nameLabel}
                  </label>
                  <input
                    id="displayName"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={SIGNUP_COPY.namePlaceholder}
                    autoComplete="given-name"
                    maxLength={64}
                    className={FIELD_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="email" className={LABEL_CLASS}>
                    {SIGNUP_COPY.emailLabel}
                  </label>
                  <input
                    id="email"
                    type="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={SIGNUP_COPY.emailPlaceholder}
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={254}
                    className={FIELD_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="password" className={LABEL_CLASS}>
                    {SIGNUP_COPY.passwordLabel}
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                      aria-describedby="passwordHint"
                      maxLength={128}
                      className={`${FIELD_CLASS} pr-20`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-pressed={showPassword}
                      className="ui-focus-ring absolute right-2 top-1/2 min-h-[44px] -translate-y-1/2 rounded-[10px] px-3 font-body text-[15px] font-bold text-primary"
                    >
                      {showPassword ? SIGNUP_COPY.hidePasswordLabel : SIGNUP_COPY.showPasswordLabel}
                    </button>
                  </div>
                  <p id="passwordHint" className="mt-1.5 font-body text-[14px] text-muted">
                    {SIGNUP_COPY.passwordHint}
                  </p>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={isLoading}
                  aria-busy={isLoading}
                  className="w-full"
                >
                  {SIGNUP_COPY.submitLabel}
                </Button>
              </form>
            </div>
          ) : null}
        </div>

        {step !== "under_18" && signupMode === "open" && schoolFeaturesEnabled ? (
          <div className="mt-4 flex justify-center">
            <SignupClassCodeField />
          </div>
        ) : null}

        {step !== "under_18" ? (
          <p className="mt-5 text-center font-body text-[15px] leading-[1.4] text-muted">
            {SIGNUP_COPY.haveAccountPrompt}{" "}
            <Link href="/login" className="ui-focus-ring rounded-[6px] font-bold text-primary">
              {SIGNUP_COPY.signInLink}
            </Link>
          </p>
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
