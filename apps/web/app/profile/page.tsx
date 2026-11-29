"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { HomeDashboardResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SparksStar } from "@/components/ui/SparksStar";

/** Authenticated learner's private self-view only (no public profiles or external sharing). */
interface MeUser {
  id: string;
  role: string;
  displayName: string;
  username: string | null;
  email: string | null;
  orgId: string;
  cohortId: string | null;
  cohortName: string | null;
  status: string;
}

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<MeUser | null>(null);
  const [homeData, setHomeData] = useState<HomeDashboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        const meJson = (await meRes.json()) as { user: MeUser };
        setUser(meJson.user);

        // Best-effort dashboard summary for Sparks count (may return 403 when consent is pending).
        const homeRes = await fetch("/api/v1/home");
        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as HomeDashboardResponse;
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
    // Classroom students return directly to the class-code tab on shared devices.
    const loginPath = user?.cohortId ? "/login?tab=class" : "/login";
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors while clearing session
    } finally {
      router.push(loginPath);
      router.refresh();
    }
  };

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
          </>
        )}
      </main>
    </StudentShell>
  );
}
