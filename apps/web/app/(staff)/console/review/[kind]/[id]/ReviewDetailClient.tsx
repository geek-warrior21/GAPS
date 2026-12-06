"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { ResolvedScreenDto } from "@gaps/contracts";
import type { ContentReviewDetail, CuratedContentKind } from "@gaps/contracts/content-review";
import { ConsoleFrame, useApi } from "@/components/console/ConsoleUi";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

type Outcome = "saved" | "changed" | "error" | null;

export function ReviewDetailClient({ kind, id }: { kind: CuratedContentKind; id: string }) {
  const path = `/api/v1/admin/content-review/${kind}/${encodeURIComponent(id)}`;
  const detail = useApi<ContentReviewDetail>(path);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);

  const decide = async (decision: "approve" | "needs_changes") => {
    if (!detail.data || busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          contentHash: detail.data.entry.contentHash,
          ...(decision === "needs_changes" ? { note: note.trim() } : {}),
        }),
      });
      setOutcome(res.ok ? "saved" : res.status === 409 ? "changed" : "error");
      if (res.ok) setNote("");
      detail.reload();
    } catch {
      setOutcome("error");
    } finally {
      setBusy(false);
    }
  };

  const d = detail.data;
  return (
    <ConsoleFrame heading={d ? d.entry.title : C.reviewHeading}>
      <Link
        href="/console/review"
        prefetch={false}
        className="inline-flex min-h-[44px] items-center font-body text-[15px] font-semibold text-ink underline ui-focus-ring"
      >
        {C.reviewBack}
      </Link>
      {detail.error ? <p role="alert">{C.loadError}</p> : null}
      {!d && !detail.error ? <p role="status">{C.loading}</p> : null}
      {d ? (
        <>
          <div className="space-y-1 font-body text-[15px] text-text">
            <p>{`${C.reviewKind[d.entry.kind]} · ${C.reviewConcept.replace("{concept}", d.conceptTitle)}`}</p>
            <p className="font-semibold text-ink" data-testid="review-state">
              {C.reviewState[d.entry.state]}
            </p>
            {d.entry.decision ? (
              <p>
                {C.reviewDecision
                  .replace("{state}", C.reviewState[d.entry.state])
                  .replace("{name}", d.entry.decision.reviewerName)
                  .replace("{date}", d.entry.decision.at.slice(0, 10))}
              </p>
            ) : null}
            {d.entry.decision?.note ? (
              <p>{C.reviewDecisionNote.replace("{note}", d.entry.decision.note)}</p>
            ) : null}
            <p className="break-all text-[13px] text-muted">
              {C.reviewHash.replace("{hash}", d.entry.contentHash)}
            </p>
          </div>

          <section className="space-y-4">
            <h2 className="font-display text-[20px] font-bold text-ink">
              {C.reviewSamplesHeading}
            </h2>
            {d.samples.map((s) => (
              <article
                key={s.label}
                className="space-y-2 rounded-[var(--radius-md)] border border-line bg-surface p-3"
                data-testid="review-sample"
              >
                <h3 className="font-body text-[15px] font-bold text-ink">
                  {C.reviewSample.replace("{label}", s.label)}
                </h3>
                {/* Read-only: the learner's screen, not answerable here. */}
                <div inert className="rounded-[var(--radius-md)] bg-surface-2 p-2">
                  <Screen screen={s.screen as ResolvedScreenDto} />
                </div>
                <p className="font-body text-[15px] text-ink">
                  {C.reviewCorrectAnswer.replace("{answer}", s.correctAnswer)}
                </p>
                <p className="font-body text-[15px] text-ink" data-testid="review-verifier">
                  {C.reviewVerifier
                    .replace("{outcome}", s.verifierOutcome)
                    .replace("{version}", s.verifierVersion)}
                </p>
              </article>
            ))}
          </section>

          {d.entry.state !== "retired" ? (
            <section className="space-y-3">
              <Button
                variant="primary"
                size="md"
                disabled={busy}
                onClick={() => void decide("approve")}
                data-testid="review-approve"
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
                  data-testid="review-note"
                />
              </label>
              <Button
                variant="secondary"
                size="md"
                disabled={busy || !note.trim()}
                onClick={() => void decide("needs_changes")}
                data-testid="review-needs-changes"
              >
                {C.reviewNeedsChanges}
              </Button>
              {outcome === "saved" ? <p role="status">{C.reviewSaved}</p> : null}
              {outcome === "changed" ? <p role="alert">{C.reviewChanged}</p> : null}
              {outcome === "error" ? <p role="alert">{C.reviewSaveError}</p> : null}
            </section>
          ) : null}
        </>
      ) : null}
    </ConsoleFrame>
  );
}
