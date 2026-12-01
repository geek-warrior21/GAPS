"use client";

import React from "react";
import type { AdminPlanDetailResponse, ResolvedScreenDto } from "@gaps/contracts";
import { ConsoleFrame, DataTable, JsonBlock, useApi } from "@/components/console/ConsoleUi";
import { Screen } from "@/components/screen";
import messages from "@/messages/en.json";

const C = messages.console;

export function PlanDetailClient({ planId }: { readonly planId: string }) {
  const { data, error } = useApi<AdminPlanDetailResponse>(
    `/api/v1/admin/plans/${encodeURIComponent(planId)}`,
  );

  return (
    <ConsoleFrame heading={C.planHeading}>
      {error ? <p role="alert">{C.loadError}</p> : null}
      {!data && !error ? <p role="status">{C.loading}</p> : null}
      {data ? (
        <div className="space-y-5" data-testid="plan-detail">
          <section className="space-y-1">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.planIntent}</h2>
            <p className="font-body text-[15px] text-ink" data-testid="plan-intent">
              {data.planRow.intent ?? "—"}
            </p>
            <p className="font-body text-[13px] text-muted">
              {data.planRow.mode} · {data.planRow.status} · {data.planRow.provider} ·{" "}
              {C.colFallback}: {data.planRow.fallbackUsed ? C.yes : C.no}
            </p>
          </section>
          <JsonBlock label={C.planBasis} value={data.basis} />
          <JsonBlock label={C.planSnapshot} value={data.snapshot} />
          <JsonBlock label={C.planBody} value={data.plan} />
          <JsonBlock label={C.planValidation} value={data.validation} />

          <section className="space-y-3">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.planScreens}</h2>
            {data.renderedScreens.map((beat) => (
              <div
                key={beat.beatId}
                className="space-y-2 rounded-[var(--radius-md)] border border-line bg-surface p-3"
              >
                <p className="font-body text-[13px] font-semibold text-muted">
                  {beat.beatId} · {beat.purpose} · {beat.action}
                </p>
                {beat.screen ? <Screen screen={beat.screen as ResolvedScreenDto} /> : null}
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.planTraces}</h2>
            {data.traces.length === 0 ? (
              <p>{C.noTraces}</p>
            ) : (
              <DataTable
                caption={C.planTraces}
                headers={[C.colCreated, "situation", "source", "beat", "move", C.colFallback]}
              >
                {data.traces.map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <td className="px-3 py-2">{new Date(t.createdAt).toLocaleString()}</td>
                    <td className="px-3 py-2">{t.situation ?? "—"}</td>
                    <td className="px-3 py-2">{t.source}</td>
                    <td className="px-3 py-2">{t.beatId ?? "—"}</td>
                    <td className="px-3 py-2">{t.moveId ?? "—"}</td>
                    <td className="px-3 py-2">{t.fallbackUsed ? C.yes : C.no}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </section>
          <JsonBlock label={C.planSessions} value={data.sessions} />
        </div>
      ) : null}
    </ConsoleFrame>
  );
}
