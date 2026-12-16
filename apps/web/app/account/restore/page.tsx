"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccountDeletionStatusDto } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import accountMessages from "@/messages/groups/account.json";
import { clearPwaUserCaches } from "@/components/pwa/PwaManager";

// Only the message groups this file renders (student routes ship only these).
const messages = { account: accountMessages };

const R = messages.account.restore;

function formatDeletionDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
}

/**
 * G3 (E4.3): signing in during the 72-hour cool-down lands here. Restoring returns the account to
 * active (class membership is not restored); otherwise the learner signs out.
 */
export default function AccountRestorePage() {
  const router = useRouter();
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const res = await fetch("/api/v1/me");
      if (!active) return;
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        user?: { status?: string; deletion?: AccountDeletionStatusDto };
      };
      if (json.user?.status !== "deletion_pending" || !json.user.deletion?.scheduledFor) {
        router.replace("/home");
        return;
      }
      setScheduledFor(json.user.deletion.scheduledFor);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleRestore() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/v1/account/restore", { method: "POST" }).catch(() => null);
    if (res?.ok) {
      router.replace("/home");
      router.refresh();
      return;
    }
    setError(R.failed);
    setBusy(false);
  }

  async function handleSignOut() {
    setBusy(true);
    await fetch("/api/v1/auth/logout", { method: "POST" }).catch(() => null);
    await clearPwaUserCaches();
    router.replace("/login");
  }

  return (
    <main className="min-h-screen bg-ground paper flex flex-col items-center justify-center px-4 py-8">
      {scheduledFor && (
        <Card tone="surface" className="w-full max-w-md space-y-4" data-testid="account-restore">
          <h1 className="font-display font-bold text-[24px] leading-tight text-ink">
            {R.heading.replace("{date}", formatDeletionDate(scheduledFor))}
          </h1>
          <p className="text-base text-text">{R.question}</p>
          <p className="text-sm text-muted leading-relaxed">{R.classNote}</p>
          {error && (
            <p role="alert" className="text-sm font-semibold text-orange-ink">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="primary"
              size="md"
              disabled={busy}
              onClick={() => void handleRestore()}
              data-testid="account-restore-btn"
            >
              {busy ? R.restoring : R.restore}
            </Button>
            <Button variant="quiet" size="md" disabled={busy} onClick={() => void handleSignOut()}>
              {R.signOut}
            </Button>
          </div>
        </Card>
      )}
    </main>
  );
}
