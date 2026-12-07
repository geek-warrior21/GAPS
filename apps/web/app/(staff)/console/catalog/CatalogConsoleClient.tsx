"use client";

import React from "react";
import Link from "next/link";
import type { AdminCatalogCoverageResponse } from "@gaps/contracts";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((t, [k, v]) => t.replace(`{${k}}`, String(v)), text);

export function CatalogConsoleClient() {
  const { data, error } = useApi<AdminCatalogCoverageResponse>("/api/v1/admin/catalog/status");
  return (
    <ConsoleFrame heading={C.catalogHeading}>
      <p className="font-body text-[15px] text-text">{C.catalogLead}</p>
      {error ? <p role="alert">{C.loadError}</p> : null}
      {!data && !error ? <p role="status">{C.loading}</p> : null}
      {data ? (
        <div className="space-y-1 font-body text-[15px] text-ink" data-testid="catalog-summary">
          <p>
            {fill(C.catalogCounts, {
              planned: data.counts.planned,
              built: data.counts.built,
              notBuilt: data.counts.failed,
              building: data.counts.building,
              reviewed: data.counts.reviewedForUnder13,
            })}
          </p>
          <p>
            {fill(C.catalogSpend, {
              spent: data.spentInr.toLocaleString("en-IN"),
              budget: data.budgetInr.toLocaleString("en-IN"),
            })}
          </p>
          <p>
            {fill(C.catalogTyped, {
              days: data.typed.days,
              catalog: data.typed.catalog,
              existing: data.typed.existing,
              generated: data.typed.generated,
              gated: data.typed.gated,
              share:
                data.typed.catalogShare === null ? C.catalogNoTyped : pct(data.typed.catalogShare),
            })}
          </p>
        </div>
      ) : null}
      {data && data.topics.length === 0 ? <p>{C.catalogNone}</p> : null}
      {data && data.topics.length > 0 ? (
        <DataTable
          caption={C.catalogHeading}
          headers={[
            C.catalogColTopic,
            C.catalogColStatus,
            C.catalogColCost,
            C.catalogColQuestions,
            C.catalogColCounting,
            C.catalogColUnder13,
          ]}
        >
          {data.topics.map((t) => (
            <tr key={t.slug} className="border-t border-line" data-testid="catalog-row">
              <td className="px-3 py-2">
                <span className="font-semibold text-ink">{t.title}</span>
                <span className="block text-[13px] text-muted">
                  {t.source === "curated" ? `${t.subject} · ${C.catalogCurated}` : t.subject}
                </span>
              </td>
              <td className="px-3 py-2">
                {C.catalogBuildStatus[t.buildStatus]}
                {t.buildError ? (
                  <span className="block text-[13px] text-muted">{t.buildError}</span>
                ) : null}
              </td>
              <td className="px-3 py-2">₹{t.costInr.toFixed(2)}</td>
              <td className="px-3 py-2">
                {t.concepts.map((c) => `${c.title}: ${c.questions}`).join(" · ") || "–"}
              </td>
              <td className="px-3 py-2">{pct(t.countingShare)}</td>
              <td className="px-3 py-2">
                {t.buildStatus !== "built" ? (
                  "–"
                ) : t.reviewedForUnder13 ? (
                  C.catalogReviewed
                ) : (
                  <Link
                    href={`/console/review/catalog/${encodeURIComponent(t.slug)}`}
                    prefetch={false}
                    className="font-semibold text-primary-deep underline"
                  >
                    {C.catalogReview}
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </ConsoleFrame>
  );
}
