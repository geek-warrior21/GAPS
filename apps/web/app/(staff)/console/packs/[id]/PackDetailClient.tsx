"use client";

import React, { useState } from "react";
import type { AdminPackDetailResponse, RichTextDto } from "@gaps/contracts";
import { ConsoleFrame, DataTable, JsonBlock, useApi } from "@/components/console/ConsoleUi";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

export function PackDetailClient({ packId }: { readonly packId: string }) {
  const { data, error, reload } = useApi<AdminPackDetailResponse>(
    `/api/v1/admin/packs/${encodeURIComponent(packId)}`,
  );
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");

  const report = async (itemId: string) => {
    setState("saving");
    try {
      const res = await fetch(
        `/api/v1/admin/packs/${encodeURIComponent(packId)}/items/${encodeURIComponent(itemId)}/report`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "answer_looks_wrong" }),
        },
      );
      setState(res.ok ? "done" : "error");
      if (res.ok) reload();
    } catch {
      setState("error");
    }
  };

  const review = async (action: "promote" | "quarantine" | "retire") => {
    setState("saving");
    try {
      const res = await fetch(`/api/v1/admin/packs/${encodeURIComponent(packId)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(note.trim() ? { action, note: note.trim() } : { action }),
      });
      setState(res.ok ? "done" : "error");
      if (res.ok) reload();
    } catch {
      setState("error");
    }
  };

  return (
    <ConsoleFrame heading={C.packHeading}>
      {error ? <p role="alert">{C.loadError}</p> : null}
      {!data && !error ? <p role="status">{C.loading}</p> : null}
      {data ? (
        <div className="space-y-5" data-testid="pack-detail">
          <p className="font-body text-[15px] text-ink">
            {data.pack.courseTitle ?? data.pack.id} ·{" "}
            {data.pack.conceptTitle ?? data.pack.conceptId} · {C.colTier}{" "}
            <span data-testid="pack-tier">{data.pack.tier}</span> · {C.colReview}{" "}
            <span data-testid="pack-review-status">{data.pack.reviewStatus}</span>
          </p>

          <section className="space-y-2">
            <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
              {C.actionNote}
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                className="min-h-[44px] rounded-[var(--radius-md)] border border-line bg-surface px-3 text-[14px] ui-focus-ring"
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="primary"
                size="md"
                disabled={state === "saving"}
                onClick={() => void review("promote")}
                data-testid="pack-promote"
              >
                {C.actionPromote}
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={state === "saving"}
                onClick={() => void review("quarantine")}
              >
                {C.actionQuarantine}
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={state === "saving"}
                onClick={() => void review("retire")}
              >
                {C.actionRetire}
              </Button>
            </div>
            {state === "done" ? (
              <p role="status" data-testid="pack-review-done">
                {C.actionDone}
              </p>
            ) : null}
            {state === "error" ? <p role="alert">{C.actionError}</p> : null}
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.packItems}</h2>
            <DataTable
              caption={C.packItems}
              headers={["#", "kind", C.colTier, C.colStatus, C.colTrust, C.colDisputes, ""]}
            >
              {data.items.map((item, idx) => (
                <tr key={item.id} className="border-t border-line align-top">
                  <td className="px-3 py-2">{idx + 1}</td>
                  <td className="px-3 py-2">{item.kind}</td>
                  <td className="px-3 py-2">{item.tier}</td>
                  <td className="px-3 py-2">{item.status}</td>
                  <td className="px-3 py-2" data-testid={`item-trust-${item.id}`}>
                    <span data-testid="item-trust-status">{item.trustStatus}</span>
                    <span className="block text-[12px] text-muted">{item.trustRuleVersion}</span>
                    {item.classApprovals > 0 ? (
                      <span className="block text-[12px] text-muted">
                        {C.packClassApprovals}: {item.classApprovals}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">{item.disputesN}</td>
                  <td className="px-3 py-2 space-y-2">
                    {Array.isArray(item.prompt) ? (
                      <RichTextViewer segments={item.prompt as RichTextDto} />
                    ) : null}
                    {item.staffFlags.map((f) => (
                      <p
                        key={f.id}
                        role="status"
                        className="font-body text-[13px] font-semibold text-orange-ink"
                        data-testid={`item-staff-flag-${item.id}`}
                      >
                        {f.summary}
                      </p>
                    ))}
                    <JsonBlock label={C.packTrustStats} value={item.trustStats} />
                    <JsonBlock label={C.packTrustHistory} value={item.trustHistory} />
                    {item.trustStatus !== "retired" && item.trustStatus !== "quarantined" ? (
                      <Button
                        variant="secondary"
                        size="md"
                        disabled={state === "saving"}
                        onClick={() => void report(item.id)}
                        data-testid={`item-report-${item.id}`}
                      >
                        {C.actionReport}
                      </Button>
                    ) : null}
                    <JsonBlock label={C.packSolver} value={item.solver} />
                    <JsonBlock label={C.packCritic} value={item.critic} />
                  </td>
                </tr>
              ))}
            </DataTable>
          </section>
          <JsonBlock label={C.packCritic} value={data.critic} />
          <JsonBlock label={C.packMisconceptions} value={data.misconceptions} />
          <JsonBlock label={C.packDisputes} value={data.disputeBreakdown} />
          <JsonBlock label={C.regradeJobs} value={data.regradeJobs} />
        </div>
      ) : null}
    </ConsoleFrame>
  );
}
