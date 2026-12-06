"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import type { AccountDeletionStatusDto } from "@gaps/contracts";
import accountMessages from "@/messages/groups/account.json";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

// Only the message groups this file renders (student routes ship only these).
const messages = { account: accountMessages };

const D = messages.account.delete;
const CONFIRM_WORD = "DELETE";

/**
 * G3 (E4.3): Profile → "Delete my account" for self-signed-up learners. A password account types
 * DELETE; a Google-only account signs in with Google again. Either way the account waits 72 hours.
 */
export function DeleteAccountCard({
  deletion,
  initialError,
}: {
  readonly deletion: AccountDeletionStatusDto;
  readonly initialError?: string | null;
}) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  if (!deletion.canSelfDelete || !deletion.confirmMethod) return null;

  async function handleTyped(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmText: typed }),
      });
      if (!res.ok) throw new Error("delete failed");
      router.replace("/login?account=deletion_scheduled");
    } catch {
      setError(D.failed);
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/account/delete/google", { method: "POST" });
      if (!res.ok) throw new Error("start failed");
      const { url } = (await res.json()) as { url: string };
      window.location.assign(url);
    } catch {
      setError(D.failed);
      setBusy(false);
    }
  }

  return (
    <Card tone="surface" className="space-y-4" data-testid="profile-delete-card">
      <div className="space-y-1">
        <h2 className="font-display font-bold text-[20px] leading-tight text-ink">{D.heading}</h2>
        <p className="text-sm text-text leading-relaxed">{D.body}</p>
        <p className="text-sm text-muted leading-relaxed">{D.classNote}</p>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-orange-ink">
          {error}
        </p>
      )}
      {deletion.confirmMethod === "type_delete" ? (
        <form onSubmit={(e) => void handleTyped(e)} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-sm text-text">{D.typePrompt}</span>
            <input
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-label={D.typeLabel}
              autoComplete="off"
              data-testid="profile-delete-input"
              className="w-full min-h-[48px] px-4 py-3 bg-surface-2 border-2 border-line rounded-xl text-ink font-body text-base focus:border-primary ui-focus-ring"
            />
          </label>
          <Button
            type="submit"
            variant="secondary"
            size="md"
            disabled={busy || typed.trim() !== CONFIRM_WORD}
            data-testid="profile-delete-submit"
          >
            {busy ? D.submitting : D.submit}
          </Button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-text">{D.googlePrompt}</p>
          <Button
            variant="secondary"
            size="md"
            disabled={busy}
            onClick={() => void handleGoogle()}
            data-testid="profile-delete-google"
          >
            {D.googleButton}
          </Button>
        </div>
      )}
    </Card>
  );
}
