"use client";

import { serverErrorText, type ApiErrorBody } from "@/components/common/server-error-text";
import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AccountDeletionStatusDto, WorldsHomeResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { clearPwaUserCaches } from "@/components/pwa/PwaManager";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { MyClassInfo } from "@/components/classes/MyClassCard";
import accountMessages from "@/messages/groups/account.json";
import legalMessages from "@/messages/groups/legal.json";
import { SparksStar } from "@/components/ui/SparksStar";

const FeedbackCard = dynamic(
  () => import("@/components/common/FeedbackCard").then((m) => m.FeedbackCard),
  { ssr: false },
);
const InstallPromptCard = dynamic(
  () => import("@/components/pwa/InstallPromptCard").then((m) => m.InstallPromptCard),
  { ssr: false },
);
const LearningPrefsCard = dynamic(
  () => import("@/components/profile/LearningPrefsCard").then((m) => m.LearningPrefsCard),
  { ssr: false },
);
const MyClassCard = dynamic(
  () => import("@/components/classes/MyClassCard").then((m) => m.MyClassCard),
  { ssr: false },
);
const DeleteAccountCard = dynamic(
  () => import("@/components/account/DeleteAccountCard").then((m) => m.DeleteAccountCard),
  { ssr: false },
);
import {
  WELCOME_COPY,
  type WelcomeAiStatus,
  describeProfileAiUnavailable,
  formatAiDailyLimitLine,
} from "@/components/welcome/welcome-helpers";

// Only the message groups this file renders (student routes ship only these).
const messages = { account: accountMessages };

/** Authenticated learner's private self-view only (no public profiles or external sharing). */
interface MeUser {
  id: string;
  role: string;
  displayName: string;
  username: string | null;
  email: string | null;
  orgId: string | null;
  cohortId: string | null;
  cohortName: string | null;
  cohortGrade?: number | null;
  learnerLevel?: string | null;
  onboardedAt?: string | null;
  isMinor?: boolean;
  ai?: WelcomeAiStatus;
  class?: MyClassInfo;
  deletion?: AccountDeletionStatusDto;
  status: string;
}

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<MeUser | null>(null);
  const [schoolFeaturesEnabled, setSchoolFeaturesEnabled] = useState(true);
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isUpdatingAi, setIsUpdatingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    async function loadProfile() {
      setIsLoading(true);
      setError(null);
      try {
        const meRes = await fetch("/api/v1/me");
        if (meRes.status === 401) {
          router.push("/login");
          return;
        }
        if (!meRes.ok) {
          throw new Error("Could not load your profile.");
        }
        const meJson = (await meRes.json()) as {
          user: MeUser;
          schoolFeaturesEnabled?: boolean;
        };
        if (meJson.user.status === "deletion_pending") {
          router.replace("/account/restore");
          return;
        }
        setUser(meJson.user);
        setSchoolFeaturesEnabled(meJson.schoolFeaturesEnabled !== false);
        // G3: a failed or mismatched Google confirmation comes back with ?delete=…
        const deleteParam = new URL(window.location.href).searchParams.get("delete");
        if (deleteParam) {
          setDeleteError(
            deleteParam === "mismatch"
              ? messages.account.delete.mismatch
              : messages.account.delete.failed,
          );
        }

        // Best-effort dashboard summary for Sparks count (may return 403 when consent is pending).
        const homeRes = await fetch("/api/v1/home");
        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as WorldsHomeResponse;
          setHomeData(homeJson);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Could not load your profile.");
      } finally {
        setIsLoading(false);
      }
    }

    loadProfile();
  }, [router]);

  const handleLogoutToLogin = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    // Class students who sign in with a PIN card return to the class-code tab on shared devices.
    const loginPath = user?.username ? "/login?tab=class" : "/login";
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
      await clearPwaUserCaches();
    } catch {
      // Ignore network errors while clearing session
    } finally {
      router.push(loginPath);
      router.refresh();
    }
  };

  const handleToggleAi = async (nextEnabled: boolean) => {
    if (isUpdatingAi || !user) return;
    setIsUpdatingAi(true);
    setAiError(null);
    try {
      const res = await fetch("/api/v1/auth/ai-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: ApiErrorBody;
        } | null;
        setAiError(serverErrorText(body?.error, WELCOME_COPY.genericError));
        return;
      }
      const json = (await res.json()) as { status: { ai: WelcomeAiStatus } };
      setUser((prev) => (prev ? { ...prev, ai: json.status.ai } : prev));
    } catch {
      setAiError(WELCOME_COPY.genericError);
    } finally {
      setIsUpdatingAi(false);
    }
  };

  // Only learners added by their school (PIN card) have AI settings managed by the class.
  const schoolManaged = Boolean(user?.cohortId) && !user?.class?.canLeave;
  const aiOptInHidden = user?.ai?.aiOptInHidden === true;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-ground flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-muted">Loading profile…</p>
        </div>
      </div>
    );
  }

  return (
    <StudentShell displayName={user?.displayName} sparksTotal={homeData?.student.sparksTotal ?? 0}>
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="space-y-1">
          <h1 className="font-display font-bold text-[28px] sm:text-[36px] leading-[1.1] text-ink">
            Profile
          </h1>
          <p className="text-sm text-muted">Your account details and shared-device controls.</p>
        </div>

        {error || !user ? (
          <Card tone="feedback" className="space-y-4">
            <p className="text-sm font-semibold text-orange-ink">
              {error || "Profile is unavailable right now."}
            </p>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Try again
            </Button>
          </Card>
        ) : (
          <>
            <Card tone="surface" className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <Avatar initial={user.displayName.slice(0, 1)} label={user.displayName} />
                <div className="space-y-0.5">
                  <h2 className="font-display font-bold text-[22px] leading-tight text-ink">
                    {user.displayName}
                  </h2>
                  <p className="text-sm font-medium text-muted">
                    {user.cohortName ? `${user.cohortName}` : "Student"}
                    {user.username ? ` · @${user.username}` : ""}
                  </p>
                </div>
              </div>

              {homeData && (
                <div className="flex items-center gap-2.5">
                  <SparksStar value={homeData.student.sparksTotal} />
                  <span className="font-body text-sm font-semibold text-ink tabular-nums">
                    {homeData.student.sparksTotal} Sparks
                  </span>
                </div>
              )}
            </Card>

            {user.onboardedAt === null && (
              <Card tone="honey" className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="font-display font-bold text-[18px] leading-tight text-ink">
                    Finish setting up your first lesson
                  </h2>
                  <p className="text-sm text-text">
                    Pick your learning level and first topic in a quick step.
                  </p>
                </div>
                <Link
                  href="/welcome"
                  data-testid="profile-continue-welcome"
                  className="min-h-[44px] inline-flex items-center px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold ui-focus-ring"
                >
                  Continue setup
                </Link>
              </Card>
            )}

            {user.role === "student" && schoolFeaturesEnabled && (
              <MyClassCard
                initialClass={user.class ?? null}
                onChanged={() => {
                  void fetch("/api/v1/me")
                    .then((res) => (res.ok ? res.json() : null))
                    .then((json: unknown) => {
                      const next = (json as { user?: MeUser } | null)?.user;
                      if (next) setUser(next);
                    })
                    .catch(() => undefined);
                }}
              />
            )}

            {user.role === "student" && <LearningPrefsCard />}

            {user.role === "student" && user.ai && (
              <Card tone="surface" data-testid="profile-ai-card" className="space-y-4">
                <div className="space-y-1">
                  <h2 className="font-display font-bold text-[20px] leading-tight text-ink">
                    {WELCOME_COPY.profileAiHeading}
                  </h2>
                  {schoolManaged ? (
                    <p className="text-sm text-text leading-relaxed">
                      {WELCOME_COPY.profileAiClassManaged}{" "}
                      {user.ai.allowed
                        ? WELCOME_COPY.profileAiOnStatus
                        : WELCOME_COPY.profileAiOffStatus}
                    </p>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-ink" data-testid="profile-ai-status">
                        {user.ai.allowed
                          ? WELCOME_COPY.profileAiOnStatus
                          : user.ai.consentMethod !== null
                            ? WELCOME_COPY.profileAiPausedStatus
                            : WELCOME_COPY.profileAiOffStatus}
                      </p>
                      {!aiOptInHidden && (user.ai.consentMethod !== null || user.ai.canOptIn) && (
                        <p className="text-sm text-muted leading-relaxed">
                          {WELCOME_COPY.aiStepWhatSent}{" "}
                          {formatAiDailyLimitLine(user.ai.dailyCallsLimit)}
                        </p>
                      )}
                      {user.ai.personalizationEligible && (
                        <p
                          className="text-sm text-muted leading-relaxed"
                          data-testid="profile-ai-planning-sentence"
                        >
                          {WELCOME_COPY.aiStepPlanning}
                        </p>
                      )}
                      {aiOptInHidden ? (
                        <p
                          className="text-sm text-muted leading-relaxed"
                          data-testid="profile-ai-under13"
                        >
                          {WELCOME_COPY.profileAiUnavailableUnder13}
                        </p>
                      ) : (
                        !user.ai.canOptIn &&
                        user.ai.consentMethod === null && (
                          <p className="text-sm text-muted leading-relaxed">
                            {describeProfileAiUnavailable(user.ai.denialReason)}
                          </p>
                        )
                      )}
                    </>
                  )}
                </div>

                {aiError && (
                  <p role="alert" className="text-sm font-semibold text-orange-ink">
                    {aiError}
                  </p>
                )}

                {!schoolManaged &&
                  !aiOptInHidden &&
                  (user.ai.consentMethod !== null || user.ai.canOptIn) && (
                    <div className="flex flex-wrap items-center gap-3">
                      {user.ai.consentMethod !== null ? (
                        <Button
                          variant="secondary"
                          size="md"
                          disabled={isUpdatingAi}
                          onClick={() => void handleToggleAi(false)}
                          data-testid="profile-ai-toggle"
                        >
                          {WELCOME_COPY.profileAiTurnOff}
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          size="md"
                          disabled={isUpdatingAi}
                          onClick={() => void handleToggleAi(true)}
                          data-testid="profile-ai-toggle"
                        >
                          {WELCOME_COPY.profileAiTurnOn}
                        </Button>
                      )}
                    </div>
                  )}
              </Card>
            )}

            <Card tone="surface" className="space-y-4">
              <div className="space-y-1">
                <h2 className="font-display font-bold text-[20px] leading-tight text-ink">
                  Not you? Switch student
                </h2>
                <p className="text-sm text-text leading-relaxed">
                  Sharing a tablet or computer? Sign out here so the next student can sign in
                  cleanly to their own learning map.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  variant="secondary"
                  size="md"
                  disabled={isSigningOut}
                  onClick={handleLogoutToLogin}
                  data-testid="profile-sign-out-btn"
                >
                  {isSigningOut ? "Signing out…" : "Sign out"}
                </Button>
                <Button
                  variant="quiet"
                  size="md"
                  disabled={isSigningOut}
                  onClick={handleLogoutToLogin}
                  data-testid="profile-switch-student-btn"
                >
                  Switch student
                </Button>
              </div>
            </Card>

            {user.deletion && (
              <DeleteAccountCard deletion={user.deletion} initialError={deleteError} />
            )}

            <FeedbackCard route="/profile" />

            <InstallPromptCard variant="profile" />

            <Card tone="surface" className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2 font-body text-[14px] font-bold text-primary">
                <Link
                  href="/privacy"
                  className="ui-focus-ring inline-flex min-h-[44px] items-center px-2 rounded-[6px] underline"
                >
                  {legalMessages.privacyLink}
                </Link>
                <Link
                  href="/terms"
                  className="ui-focus-ring inline-flex min-h-[44px] items-center px-2 rounded-[6px] underline"
                >
                  {legalMessages.termsLink}
                </Link>
              </div>
            </Card>
          </>
        )}
      </main>
    </StudentShell>
  );
}
