"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { ClassCodeEntryLazy } from "@/components/classes/ClassCodeEntryLazy";
import legalMessages from "@/messages/groups/legal.json";
import {
  CLASS_JOIN_COPY,
  normalizeClassCodeInput,
  savePendingClassCode,
} from "@/components/classes/class-join-helpers";

type View = "loading" | "signed_out" | "not_for_you" | "entry";

const LINK_CLASS =
  "ui-focus-ring inline-flex min-h-[48px] items-center justify-center rounded-[var(--radius-md)] px-6 py-2.5 font-body text-[17px] font-bold";

export function JoinClassClient({ rawCode }: { readonly rawCode: string }) {
  const code = normalizeClassCodeInput(decodeURIComponent(rawCode));
  const router = useRouter();
  const [view, setView] = useState<View>("loading");
  const [onboarded, setOnboarded] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/me")
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          savePendingClassCode(code);
          setView("signed_out");
          return;
        }
        const body = (await res.json().catch(() => null)) as {
          user?: { role?: string; username?: string | null; onboardedAt?: string | null };
        } | null;
        if (!active) return;
        const user = body?.user;
        if (!user || user.role !== "student" || user.username) {
          setView("not_for_you");
          return;
        }
        setOnboarded(user.onboardedAt !== null && user.onboardedAt !== undefined);
        setView("entry");
      })
      .catch(() => {
        if (active) setView("signed_out");
      });
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <div className="min-h-screen bg-ground flex flex-col">
      <main className="flex-1 w-full max-w-xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex items-center gap-3">
          <BrandLogo size={48} alt="Gaps" />
          <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-[1.12] text-ink">
            {CLASS_JOIN_COPY.joinPage.heading}
          </h1>
        </div>

        {view === "loading" && (
          <p className="text-sm font-semibold text-muted" aria-live="polite">
            {CLASS_JOIN_COPY.joinPage.loading}
          </p>
        )}

        {view === "signed_out" && (
          <Card tone="surface" className="space-y-4" data-testid="join-signed-out">
            <p className="text-base text-text leading-relaxed">
              {CLASS_JOIN_COPY.joinPage.signedOutBody}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/signup"
                data-testid="join-sign-up"
                className={`${LINK_CLASS} bg-primary text-surface ui-btn-primary`}
              >
                {CLASS_JOIN_COPY.joinPage.signUp}
              </Link>
              <Link
                href="/login"
                data-testid="join-log-in"
                className={`${LINK_CLASS} border-2 border-line bg-surface text-primary-deep`}
              >
                {CLASS_JOIN_COPY.joinPage.logIn}
              </Link>
            </div>
          </Card>
        )}

        {view === "not_for_you" && (
          <Card tone="surface" className="space-y-4" data-testid="join-not-for-you">
            <h2 className="font-display font-bold text-[20px] leading-tight text-ink">
              {CLASS_JOIN_COPY.joinPage.notForYouHeading}
            </h2>
            <p className="text-base text-text">{CLASS_JOIN_COPY.joinPage.notForYouBody}</p>
            <Link
              href="/"
              className={`${LINK_CLASS} border-2 border-line bg-surface text-primary-deep`}
            >
              {CLASS_JOIN_COPY.joinPage.goHome}
            </Link>
          </Card>
        )}

        {view === "entry" && (
          <Card tone="surface">
            <ClassCodeEntryLazy
              initialCode={code}
              showHeading={false}
              onJoined={() => {
                router.push(onboarded ? "/home" : "/welcome");
                router.refresh();
              }}
              onNotNow={() => router.push(onboarded ? "/home" : "/welcome")}
            />
          </Card>
        )}

        <footer className="flex flex-wrap justify-center gap-4 font-body text-[14px] font-semibold text-muted">
          <Link
            href="/privacy"
            className="ui-focus-ring rounded-[6px] hover:text-primary underline"
          >
            {legalMessages.privacyLink}
          </Link>
          <Link href="/terms" className="ui-focus-ring rounded-[6px] hover:text-primary underline">
            {legalMessages.termsLink}
          </Link>
        </footer>
      </main>
    </div>
  );
}
