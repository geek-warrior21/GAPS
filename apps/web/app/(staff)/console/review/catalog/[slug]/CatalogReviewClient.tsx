"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { AdminCatalogTopicReview } from "@gaps/contracts";
import { ConsoleFrame, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

type Outcome = "saved" | "changed" | "error" | null;

const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((t, [k, v]) => t.replace(`{${k}}`, String(v)), text);

/** Session 15: read a built catalog topic and approve it for under-13 use (or not). */
export function CatalogReviewClient({ slug }: { slug: string }) {
  const path = `/api/v1/admin/catalog/topics/${encodeURIComponent(slug)}`;
  const review = useApi<AdminCatalogTopicReview>(path);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);

  const decide = async (decision: "approve" | "needs_changes") => {
    if (!review.data || busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          contentHash: review.data.contentHash,
          ...(decision === "needs_changes" ? { note: note.trim() } : {}),
        }),
      });
      setOutcome(res.ok ? "saved" : res.status === 409 ? "changed" : "error");
      if (res.ok) setNote("");
      review.reload();
    } catch {
      setOutcome("error");
    } finally {
      setBusy(false);
    }
  };

  const d = review.data;
  return (
    <ConsoleFrame heading={d ? d.title : C.catalogReviewHeading}>
      <div className="flex flex-wrap gap-4">
        <Link
          href="/console/review"
          prefetch={false}
          className="inline-flex min-h-[44px] items-center font-body text-[15px] font-semibold text-ink underline ui-focus-ring"
        >
          {C.reviewBack}
        </Link>
        <Link
          href="/console/catalog"
          prefetch={false}
          className="inline-flex min-h-[44px] items-center font-body text-[15px] font-semibold text-ink underline ui-focus-ring"
        >
          {C.catalogReviewBack}
        </Link>
      </div>
      <p className="font-body text-[15px] text-text">{C.catalogReviewTopicLead}</p>
      {review.error ? <p role="alert">{C.loadError}</p> : null}
      {!d && !review.error ? <p role="status">{C.loading}</p> : null}
      {d ? (
        <>
          <div className="space-y-1 font-body text-[15px] text-text">
            <p>
              {fill(C.catalogReviewRef, { level: d.level, subject: d.subject, ref: d.syllabusRef })}
            </p>
            <p className="font-semibold text-ink" data-testid="catalog-review-state">
              {C.reviewState[d.state]}
            </p>
            {d.decision ? (
              <p>
                {fill(C.reviewDecision, {
                  state: C.reviewState[d.state],
                  name: d.decision.reviewerName,
                  date: d.decision.at.slice(0, 10),
                })}
              </p>
            ) : null}
            {d.decision?.note ? (
              <p>{fill(C.reviewDecisionNote, { note: d.decision.note })}</p>
            ) : null}
            <p className="break-all text-[13px] text-muted">
              {fill(C.reviewHash, { hash: d.contentHash })}
            </p>
          </div>

          {d.concepts.map((c) => (
            <section
              key={c.conceptId}
              className="space-y-3 rounded-[var(--radius-md)] border border-line bg-surface p-3"
            >
              <h2 className="font-display text-[20px] font-bold text-ink">{c.title}</h2>
              <p className="font-body text-[15px] text-text">
                {fill(C.catalogReviewObjective, { objective: c.objective })}
              </p>
              {c.explanations.length > 0 ? (
                <div className="space-y-1">
                  <h3 className="font-body text-[15px] font-bold text-ink">
                    {C.catalogReviewExplanations}
                  </h3>
                  {c.explanations.map((e, i) => (
                    <p key={i} className="font-body text-[15px] text-text">
                      {e}
                    </p>
                  ))}
                </div>
              ) : null}
              {c.misconceptions.length > 0 ? (
                <div className="space-y-1">
                  <h3 className="font-body text-[15px] font-bold text-ink">
                    {C.catalogReviewMisconceptions}
                  </h3>
                  <ul className="list-disc pl-5 font-body text-[15px] text-text">
                    {c.misconceptions.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {c.questions.map((q, n) => (
                <article
                  key={q.id}
                  className="space-y-1 rounded-[var(--radius-md)] bg-surface-2 p-3 font-body text-[15px] text-ink"
                  data-testid="catalog-review-question"
                >
                  <h3 className="font-bold">
                    {fill(C.catalogReviewQuestion, {
                      n: n + 1,
                      difficulty: q.difficulty,
                      trust: q.trustStatus,
                    })}
                  </h3>
                  <p>{q.prompt}</p>
                  <p className="break-all">{fill(C.catalogReviewAnswer, { answer: q.answer })}</p>
                  {q.hints.length > 0 ? (
                    <p>
                      {C.catalogReviewHints}: {q.hints.join(" · ")}
                    </p>
                  ) : null}
                  {q.workedExample.length > 0 ? (
                    <p>
                      {C.catalogReviewWorked}: {q.workedExample.join(" → ")}
                    </p>
                  ) : null}
                </article>
              ))}
            </section>
          ))}

          <section className="space-y-3">
            <Button
              variant="primary"
              size="md"
              disabled={busy}
              onClick={() => void decide("approve")}
              data-testid="catalog-review-approve"
            >
              {busy ? C.reviewSaving : C.reviewApprove}
            </Button>
            <label className="block space-y-1 font-body text-[14px] font-semibold text-text">
              <span>{C.reviewNote}</span>
              <textarea
                className="ui-focus-ring min-h-[88px] w-full rounded-[10px] border-2 border-line bg-surface p-3 font-body text-[15px] text-ink"
                value={note}
                maxLength={1000}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <Button
              variant="secondary"
              size="md"
              disabled={busy || !note.trim()}
              onClick={() => void decide("needs_changes")}
            >
              {C.reviewNeedsChanges}
            </Button>
            {outcome === "saved" ? <p role="status">{C.reviewSaved}</p> : null}
            {outcome === "changed" ? <p role="alert">{C.reviewChanged}</p> : null}
            {outcome === "error" ? <p role="alert">{C.reviewSaveError}</p> : null}
          </section>
        </>
      ) : null}
    </ConsoleFrame>
  );
}
