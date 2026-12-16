"use client";

import React, { useState } from "react";
import { FEEDBACK_NOTE_MAX } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import feedbackMessages from "@/messages/groups/feedback.json";

const F = feedbackMessages;

const FACES = [
  { rating: 1, emoji: "😟", label: F.rating1 },
  { rating: 2, emoji: "😕", label: F.rating2 },
  { rating: 3, emoji: "😐", label: F.rating3 },
  { rating: 4, emoji: "🙂", label: F.rating4 },
  { rating: 5, emoji: "😄", label: F.rating5 },
] as const;

export function FeedbackCard({ route, sessionId }: { route: string; sessionId?: string }) {
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || rating === null) return;
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/v1/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating,
          note: note.trim() || undefined,
          route,
          sessionId,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSubmitted(true);
      setNote("");
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (submitted) {
    return (
      <Card tone="surface" className="space-y-3" data-testid="feedback-card-done">
        <p className="font-display text-[17px] font-bold text-ink">{F.thanks}</p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setSubmitted(false);
            setRating(null);
          }}
        >
          {F.sendAnother}
        </Button>
      </Card>
    );
  }

  return (
    <Card tone="surface" className="space-y-3" data-testid="feedback-card">
      <div>
        <h2 className="font-display text-[17px] font-bold text-ink">{F.heading}</h2>
        <p className="font-body text-[14px] text-text">{F.lead}</p>
      </div>

      <form onSubmit={submit} className="space-y-3">
        <fieldset className="space-y-1.5">
          <legend className="font-body text-[14px] font-bold text-ink">{F.facesLabel}</legend>
          <div className="grid grid-cols-5 gap-2">
            {FACES.map((face) => {
              const selected = rating === face.rating;
              return (
                <button
                  key={face.rating}
                  type="button"
                  onClick={() => setRating(face.rating)}
                  aria-pressed={selected}
                  aria-label={face.label}
                  data-testid={`feedback-rating-${face.rating}`}
                  className={`ui-focus-ring flex min-h-[48px] flex-col items-center justify-center rounded-[12px] border-2 px-1 py-2 text-center transition-colors ${
                    selected
                      ? "border-primary bg-primary-tint text-primary"
                      : "border-line bg-ground text-ink"
                  }`}
                >
                  <span aria-hidden="true" className="text-[20px] leading-none">
                    {face.emoji}
                  </span>
                  <span className="mt-1 font-body text-[11px] font-bold leading-tight">
                    {face.label}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="block space-y-1">
          <span className="font-body text-[13px] font-bold text-text">{F.noteLabel}</span>
          <textarea
            value={note}
            maxLength={FEEDBACK_NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder={F.notePlaceholder}
            rows={2}
            data-testid="feedback-note"
            className="ui-focus-ring w-full rounded-[12px] border-2 border-line bg-surface px-3 py-2 font-body text-[14px] text-ink"
          />
        </label>

        {error && (
          <p className="font-body text-[13px] font-bold text-rose" role="alert">
            {F.error}
          </p>
        )}

        <Button
          type="submit"
          variant="secondary"
          disabled={rating === null || busy}
          data-testid="feedback-submit"
        >
          {busy ? F.sending : F.submit}
        </Button>
      </form>
    </Card>
  );
}
