"use client";

import React, { useState } from "react";
import { ConsoleFrame, DataTable } from "@/components/console/ConsoleUi";

interface ChapterEstimate {
  slug: string;
  title: string;
  subject: string;
  level: string;
  calls: number;
  worstCaseCalls: number;
  totalTokens: number;
  worstCaseTokens: number;
  costInr: number;
  worstCaseCostInr: number;
}

interface BatchEstimate {
  chapters: ChapterEstimate[];
  chapterCount: number;
  totalCalls: number;
  totalWorstCaseCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalWorstCaseTokens: number;
  totalCostInr: number;
  totalWorstCaseCostInr: number;
  capInr: number;
  monthlyBudgetInr: number;
  monthlyBudgetRemainingInr: number;
  exceedsCap: boolean;
  exceedsMonthlyBudget: boolean;
}

export function LibraryConsoleClient() {
  const [subject, setSubject] = useState("maths");
  const [classLevel, setClassLevel] = useState("6");
  const [customTitles, setCustomTitles] = useState("");
  const [estimate, setEstimate] = useState<BatchEstimate | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function runEstimate() {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const titles = customTitles
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length >= 2);
      const res = await fetch("/api/v1/admin/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          titles.length > 0
            ? { action: "estimate", customTitles: titles, gradeBand: classLevel }
            : { action: "estimate", subject, classLevel },
        ),
      });
      const data = (await res.json()) as { estimate?: BatchEstimate; error?: { message?: string } };
      if (!res.ok || !data.estimate) {
        setErrorMsg(data.error?.message ?? "Estimate failed.");
      } else {
        setEstimate(data.estimate);
      }
    } catch {
      setErrorMsg("Network error while estimating batch.");
    } finally {
      setBusy(false);
    }
  }

  async function startBatch() {
    if (!estimate) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const titles = customTitles
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length >= 2);
      const res = await fetch("/api/v1/admin/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          titles.length > 0
            ? { action: "start", customTitles: titles, gradeBand: classLevel, confirm: true }
            : { action: "start", subject, classLevel, confirm: true },
        ),
      });
      const data = (await res.json()) as {
        started?: boolean;
        chapterCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMsg(data.error?.message ?? "Could not start batch.");
      } else {
        setStatusMsg(
          `Started background batch for ${data.chapterCount ?? estimate.chapterCount} chapter(s). Review finished topics in /console/review.`,
        );
      }
    } catch {
      setErrorMsg("Network error while starting batch.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConsoleFrame heading="Library batch generation (v2)">
      <p className="font-body text-[15px] text-text">
        Pick catalog plan chapters by subject and class, or paste beyond-school titles (one per
        line). Always run a dry-run estimate first.
      </p>

      <div className="grid gap-3 rounded-[var(--radius-md)] border border-line bg-surface p-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1 font-body text-[14px]">
          <span className="font-semibold text-ink">Subject</span>
          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="rounded border border-line bg-bg px-3 py-2"
            data-testid="library-subject"
          >
            <option value="maths">Maths</option>
            <option value="science">Science</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 font-body text-[14px]">
          <span className="font-semibold text-ink">Class</span>
          <select
            value={classLevel}
            onChange={(e) => setClassLevel(e.target.value)}
            className="rounded border border-line bg-bg px-3 py-2"
            data-testid="library-class"
          >
            {["6", "7", "8", "9", "10"].map((lvl) => (
              <option key={lvl} value={lvl}>
                Class {lvl}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runEstimate()}
            className="min-h-[44px] w-full rounded-[var(--radius-md)] bg-ink px-4 py-2 font-body text-[14px] font-semibold text-surface"
            data-testid="library-estimate-btn"
          >
            Dry-run estimate
          </button>
        </div>
      </div>

      <label className="flex flex-col gap-1 font-body text-[14px]">
        <span className="font-semibold text-ink">
          Or paste beyond-school titles (one per line; overrides catalog filter)
        </span>
        <textarea
          rows={3}
          value={customTitles}
          onChange={(e) => setCustomTitles(e.target.value)}
          placeholder="Our Solar System&#10;Money basics: budgets and saving"
          className="rounded border border-line bg-surface p-3 font-body text-[14px]"
          data-testid="library-custom-titles"
        />
      </label>

      {errorMsg ? (
        <p role="alert" className="font-body text-[14px] font-semibold text-orange-ink">
          {errorMsg}
        </p>
      ) : null}
      {statusMsg ? (
        <p role="status" className="font-body text-[14px] font-semibold text-green-ink">
          {statusMsg}
        </p>
      ) : null}

      {estimate ? (
        <section className="space-y-3" data-testid="library-estimate-result">
          <div className="rounded-[var(--radius-md)] border border-line bg-surface p-4 font-body text-[14px]">
            <p className="font-semibold text-ink">
              Expected: {estimate.chapterCount} chapter(s) · {estimate.totalCalls.toLocaleString()}{" "}
              calls · {estimate.totalTokens.toLocaleString()} tok · ₹
              {estimate.totalCostInr.toFixed(2)}
            </p>
            <p className="font-semibold text-ink">
              Worst case (with reasoning + regenerate-once):{" "}
              {estimate.totalWorstCaseCalls.toLocaleString()} calls ·{" "}
              {estimate.totalWorstCaseTokens.toLocaleString()} tok · ₹
              {estimate.totalWorstCaseCostInr.toFixed(2)}
            </p>
            <p className="text-text">
              Batch cap (on worst case): ₹{estimate.capInr.toFixed(2)} (
              {estimate.exceedsCap ? "EXCEEDS CAP" : "OK"}) · Monthly remaining: ₹
              {estimate.monthlyBudgetRemainingInr.toFixed(2)}
            </p>
            <button
              type="button"
              disabled={
                busy ||
                estimate.exceedsCap ||
                estimate.exceedsMonthlyBudget ||
                estimate.chapterCount === 0
              }
              onClick={() => void startBatch()}
              className="mt-3 min-h-[44px] rounded-[var(--radius-md)] bg-primary-deep px-4 py-2 font-semibold text-white disabled:opacity-50"
              data-testid="library-confirm-start-btn"
            >
              Confirm &amp; start batch
            </button>
          </div>

          <DataTable
            caption="Estimated chapters"
            headers={["Class", "Chapter", "Expected", "Worst case"]}
          >
            {estimate.chapters.map((ch) => (
              <tr key={ch.slug} className="border-t border-line">
                <td className="px-3 py-2">{ch.level}</td>
                <td className="px-3 py-2 font-semibold">{ch.title}</td>
                <td className="px-3 py-2">
                  {ch.calls} calls · {ch.totalTokens.toLocaleString()} tok · ₹
                  {ch.costInr.toFixed(2)}
                </td>
                <td className="px-3 py-2">
                  {ch.worstCaseCalls} calls · {ch.worstCaseTokens.toLocaleString()} tok · ₹
                  {ch.worstCaseCostInr.toFixed(2)}
                </td>
              </tr>
            ))}
          </DataTable>
        </section>
      ) : null}
    </ConsoleFrame>
  );
}
