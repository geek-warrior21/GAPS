"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { AdminPlansListResponse } from "@gaps/contracts";
import type { AdminPlanSampleResponse } from "@gaps/contracts/plan-ratings";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;
const STATUSES = ["ready", "active", "shadow", "fallback", "superseded", "failed"] as const;

const selectClass =
  "min-h-[44px] rounded-[var(--radius-md)] border border-line bg-surface px-2 font-body text-[14px] text-ink ui-focus-ring";

const INDIVIDUALS = "__individuals__";

/** §A17 line 4: a random set of 30 shadow plans for one population, listed for rating. */
function PlanSamplePanel({ cohorts }: { readonly cohorts: AdminPlansListResponse["cohorts"] }) {
  const [population, setPopulation] = useState("");
  const [sample, setSample] = useState<AdminPlanSampleResponse | null>(null);
  const [failed, setFailed] = useState(false);

  const draw = async () => {
    if (!population) return;
    setFailed(false);
    try {
      const res = await fetch("/api/v1/admin/plans/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          population === INDIVIDUALS ? { individuals: true } : { cohortId: population },
        ),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSample((await res.json()) as AdminPlanSampleResponse);
    } catch {
      setFailed(true);
    }
  };

  return (
    <section className="space-y-3" aria-labelledby="plan-sample-heading" data-testid="plan-sample">
      <h2 id="plan-sample-heading" className="font-body text-[15px] font-bold text-ink">
        {C.sampleHeading}
      </h2>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
          {C.samplePopulation}
          <select
            className={selectClass}
            value={population}
            onChange={(e) => setPopulation(e.target.value)}
            data-testid="plan-sample-population"
          >
            <option value="">—</option>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={INDIVIDUALS}>{C.sampleIndividuals}</option>
          </select>
        </label>
        <Button
          variant="primary"
          size="md"
          disabled={!population}
          onClick={() => void draw()}
          data-testid="plan-sample-button"
        >
          {C.sampleButton}
        </Button>
      </div>
      {failed ? <p role="alert">{C.loadError}</p> : null}
      {sample && sample.plans.length === 0 ? <p>{C.sampleEmpty}</p> : null}
      {sample && sample.plans.length > 0 ? (
        <DataTable
          caption={C.sampleHeading}
          headers={[C.colCreated, C.colConcept, C.colIntent, C.colRated]}
        >
          {sample.plans.map((p) => (
            <tr key={p.id} className="border-t border-line" data-testid="plan-sample-row">
              <td className="px-3 py-2">
                <Link
                  href={`/console/plans/${p.id}`}
                  prefetch={false}
                  className="font-semibold text-primary-deep underline"
                >
                  {new Date(p.createdAt).toLocaleString()}
                </Link>
              </td>
              <td className="px-3 py-2">{p.conceptTitle ?? p.conceptId}</td>
              <td className="px-3 py-2">{p.intent ?? "—"}</td>
              <td className="px-3 py-2">{p.ratedByMe ? C.sampleRated : C.sampleNotRated}</td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </section>
  );
}

export function PlansConsoleClient() {
  const [cohortId, setCohortId] = useState("");
  const [status, setStatus] = useState("");
  const [fallback, setFallback] = useState("");
  const query = new URLSearchParams();
  if (cohortId) query.set("cohortId", cohortId);
  if (status) query.set("status", status);
  if (fallback) query.set("fallback", fallback);
  const { data, error } = useApi<AdminPlansListResponse>(`/api/v1/admin/plans?${query.toString()}`);

  return (
    <ConsoleFrame heading={C.plansHeading}>
      {data ? <PlanSamplePanel cohorts={data.cohorts} /> : null}
      <div className="flex flex-wrap gap-4" role="group" aria-label={C.plansHeading}>
        <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
          {C.filterCohort}
          <select
            className={selectClass}
            value={cohortId}
            onChange={(e) => setCohortId(e.target.value)}
            data-testid="plans-filter-cohort"
          >
            <option value="">{C.any}</option>
            {(data?.cohorts ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
          {C.filterStatus}
          <select
            className={selectClass}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">{C.any}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
          {C.filterFallback}
          <select
            className={selectClass}
            value={fallback}
            onChange={(e) => setFallback(e.target.value)}
          >
            <option value="">{C.any}</option>
            <option value="true">{C.yes}</option>
            <option value="false">{C.no}</option>
          </select>
        </label>
      </div>

      {error ? <p role="alert">{C.loadError}</p> : null}
      {!data && !error ? <p role="status">{C.loading}</p> : null}
      {data && data.plans.length === 0 ? <p>{C.noPlans}</p> : null}
      {data && data.plans.length > 0 ? (
        <DataTable
          caption={C.plansHeading}
          headers={[
            C.colCreated,
            C.colConcept,
            C.colClass,
            C.colMode,
            C.colStatus,
            C.colProvider,
            C.colFallback,
            C.colValid,
            C.colIntent,
          ]}
        >
          {data.plans.map((p) => (
            <tr key={p.id} className="border-t border-line" data-testid="plan-row">
              <td className="px-3 py-2">
                <Link
                  href={`/console/plans/${p.id}`}
                  prefetch={false}
                  className="font-semibold text-primary-deep underline"
                >
                  {new Date(p.createdAt).toLocaleString()}
                </Link>
              </td>
              <td className="px-3 py-2">{p.conceptTitle ?? p.conceptId}</td>
              <td className="px-3 py-2">{p.cohortName ?? "—"}</td>
              <td className="px-3 py-2">{p.mode}</td>
              <td className="px-3 py-2">{p.status}</td>
              <td className="px-3 py-2">{p.provider}</td>
              <td className="px-3 py-2">{p.fallbackUsed ? C.yes : C.no}</td>
              <td className="px-3 py-2">{p.validationOk ? C.yes : C.no}</td>
              <td className="px-3 py-2">{p.intent ?? "—"}</td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </ConsoleFrame>
  );
}
