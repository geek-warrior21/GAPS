"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import legalMessages from "@/messages/groups/legal.json";

interface LegalStatusState {
  readonly needsAcceptance: boolean;
  readonly privacyVersion: string;
  readonly termsVersion: string;
  readonly requiresParentAck: boolean;
}

export function LegalReacceptDialog() {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [legal, setLegal] = useState<LegalStatusState | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [parentAck, setParentAck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { legal?: LegalStatusState } } | null) => {
        if (!active || !data?.user?.legal?.needsAcceptance) return;
        setLegal(data.user.legal);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || !legal?.needsAcceptance) return;
    if (!dlg.open && typeof dlg.showModal === "function") {
      dlg.showModal();
    }
  }, [legal]);

  if (!legal?.needsAcceptance) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!agreed || (legal.requiresParentAck && !parentAck)) {
      setError(legalMessages.reacceptError);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/me/legal-accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          privacyVersion: legal.privacyVersion,
          termsVersion: legal.termsVersion,
          ...(legal.requiresParentAck ? { parentAck: true } : {}),
        }),
      });
      if (!res.ok) {
        setError(legalMessages.reacceptError);
        setSubmitting(false);
        return;
      }
      dialogRef.current?.close();
      setLegal(null);
    } catch {
      setError(legalMessages.reacceptError);
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="legal-reaccept-title"
      onCancel={(e) => e.preventDefault()}
      className="m-auto w-[min(92vw,460px)] rounded-[24px] border-2 border-line bg-surface p-6 text-text shadow-[0_16px_40px_var(--card-shadow)] overscroll-contain backdrop:bg-ink/40"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <h1 id="legal-reaccept-title" className="font-display text-[22px] font-bold text-ink">
          {legalMessages.reacceptTitle}
        </h1>
        <p className="font-body text-[15px] leading-relaxed text-text">
          {legalMessages.reacceptBody}
        </p>

        <div className="flex flex-wrap gap-4 font-body text-[14px] font-bold text-primary">
          <Link href="/privacy" target="_blank" className="ui-focus-ring rounded-[6px] underline">
            {legalMessages.privacyLink}
          </Link>
          <Link href="/terms" target="_blank" className="ui-focus-ring rounded-[6px] underline">
            {legalMessages.termsLink}
          </Link>
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-1 h-[20px] w-[20px] shrink-0 accent-primary"
          />
          <span className="font-body text-[14px] leading-snug text-text">
            {legalMessages.reacceptAgree}
          </span>
        </label>

        {legal.requiresParentAck && (
          <div className="space-y-2 rounded-[14px] border-2 border-line bg-surface-2 p-3.5">
            <p className="font-body text-[14px] font-bold text-ink">
              {legalMessages.reacceptParentBoxTitle}
            </p>
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={parentAck}
                onChange={(e) => setParentAck(e.target.checked)}
                className="mt-1 h-[20px] w-[20px] shrink-0 accent-primary"
              />
              <span className="font-body text-[14px] leading-snug text-text">
                {legalMessages.reacceptParentAck}
              </span>
            </label>
          </div>
        )}

        {error && (
          <p role="alert" className="font-body text-[14px] font-semibold text-orange-ink">
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="primary"
          size="md"
          disabled={submitting}
          className="w-full"
          data-testid="legal-reaccept-submit"
        >
          {legalMessages.reacceptSubmit}
        </Button>
      </form>
    </dialog>
  );
}
