"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import staffLoginMessages from "@/messages/groups/staffLogin.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { staffLogin: staffLoginMessages };

const C = messages.staffLogin;
const FIELD_CLASS =
  "ui-focus-ring h-[52px] w-full min-w-0 rounded-[14px] border-2 border-line bg-surface px-3.5 font-body text-[18px] text-ink placeholder:text-muted/50 focus:border-primary";
const LABEL_CLASS = "mb-1.5 block font-body text-[14px] font-semibold text-text";

/** Teacher and staff sign-in (SPEC §11). Learners use /login. */
export default function StaffLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enrolment, setEnrolment] = useState<{ secret: string; otpauthUri: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/staff-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(code.trim() ? { totp: code.trim() } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        redirectTo?: string;
        error?: { code?: string; message?: string };
        enrolment?: { secret: string; otpauthUri: string };
      };
      // Session 10: a staff admin's first sign-in shows the key to add to an authenticator.
      if (res.status === 409 && data.enrolment) {
        setEnrolment(data.enrolment);
        return;
      }
      if (res.ok && data.redirectTo) {
        router.push(data.redirectTo);
        return;
      }
      setError(res.status === 429 ? C.tooMany : (data.error?.message ?? C.failed));
    } catch {
      setError(C.networkError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-ground paper flex items-center justify-center px-4 py-10">
      <Card tone="surface" padding="lg" className="w-full max-w-[440px] space-y-5">
        <div className="space-y-1">
          <h1 className="font-display text-[26px] font-bold text-ink">{C.heading}</h1>
          <p className="font-body text-[15px] text-muted">{C.lead}</p>
        </div>
        <form
          onSubmit={submit}
          className="flex flex-col gap-4"
          noValidate
          data-testid="staff-login-form"
        >
          <div>
            <label htmlFor="staff-email" className={LABEL_CLASS}>
              {C.emailLabel}
            </label>
            <input
              id="staff-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label htmlFor="staff-password" className={LABEL_CLASS}>
              {C.passwordLabel}
            </label>
            <input
              id="staff-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label htmlFor="staff-code" className={LABEL_CLASS}>
              {C.codeLabel}
            </label>
            <input
              id="staff-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              aria-describedby="staff-code-hint"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className={FIELD_CLASS}
            />
            <p id="staff-code-hint" className="mt-1.5 font-body text-[13px] text-muted">
              {C.codeHint}
            </p>
          </div>
          {enrolment ? (
            <section
              className="space-y-2 rounded-[14px] border-2 border-line bg-surface-2 p-3.5"
              data-testid="staff-totp-enrolment"
              aria-labelledby="staff-enrol-heading"
            >
              <h2 id="staff-enrol-heading" className="font-body text-[16px] font-bold text-ink">
                {C.enrolHeading}
              </h2>
              <p className="font-body text-[14px] text-text">{C.enrolBody}</p>
              <p className="font-body text-[13px] font-semibold text-muted">{C.enrolKeyLabel}</p>
              <p
                className="break-all font-display text-[17px] font-bold tracking-[0.1em] text-ink"
                data-testid="staff-totp-secret"
              >
                {enrolment.secret.replace(/(.{4})/g, "$1 ").trim()}
              </p>
              <a
                href={enrolment.otpauthUri}
                className="ui-focus-ring inline-flex min-h-[44px] items-center font-body text-[15px] font-bold text-primary underline"
              >
                {C.enrolLink}
              </a>
            </section>
          ) : null}
          {error ? (
            <p
              role="alert"
              data-testid="staff-login-error"
              className="font-body text-[15px] font-semibold text-ink"
            >
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={submitting || !email || !password}
          >
            {submitting ? C.submitting : C.submit}
          </Button>
        </form>
      </Card>
    </main>
  );
}
