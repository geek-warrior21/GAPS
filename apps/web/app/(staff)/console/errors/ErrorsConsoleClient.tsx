"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { AdminErrorGroupsResponse, ErrorGroupStatus, ErrorSource } from "@gaps/contracts";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

export function ErrorsConsoleClient({ defaultVersion }: { readonly defaultVersion: string }) {
  const [statusFilter, setStatusFilter] = useState<ErrorGroupStatus | "all">("open");
  const [sourceFilter, setSourceFilter] = useState<ErrorSource | "all">("all");
  const [sinceVersion, setSinceVersion] = useState<string>(defaultVersion);
  const [sendingTest, setSendingTest] = useState(false);
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);

  const query = new URLSearchParams();
  query.set("status", statusFilter);
  if (sourceFilter !== "all") query.set("source", sourceFilter);
  if (sinceVersion && sinceVersion !== "all") query.set("sinceVersion", sinceVersion);

  const { data, error, reload } = useApi<AdminErrorGroupsResponse>(
    `/api/v1/admin/errors?${query.toString()}`,
  );

  const updateStatus = async (groupId: string, nextStatus: ErrorGroupStatus) => {
    setBusyGroupId(groupId);
    try {
      const res = await fetch(`/api/v1/admin/errors/${encodeURIComponent(groupId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      await res.arrayBuffer().catch(() => undefined);
      reload();
    } finally {
      setBusyGroupId(null);
    }
  };

  const sendTestErrors = async () => {
    setSendingTest(true);
    setTestNotice(null);
    try {
      const serverErr = new Error("Synthetic client test error triggered from Console");
      const [srvRes, cliRes] = await Promise.all([
        fetch("/api/v1/admin/errors/test", { method: "POST" }),
        fetch("/api/v1/client-errors", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "ConsoleTestClientError",
            message: serverErr.message,
            stack: serverErr.stack ?? "ConsoleTestClientError: synthetic client test",
            route: "/console/errors",
            appVersion: defaultVersion,
            kind: "test",
          }),
        }),
      ]);
      await Promise.all([
        srvRes.arrayBuffer().catch(() => undefined),
        cliRes.arrayBuffer().catch(() => undefined),
      ]);
      if (srvRes.ok && cliRes.ok) {
        setTestNotice(C.errorsTestSent);
        setStatusFilter("open");
        setSourceFilter("all");
        // Small delay for fire-and-forget client-errors persistence before reloading.
        setTimeout(() => reload(), 250);
      } else {
        setTestNotice(C.errorsTestProblem);
      }
    } catch {
      setTestNotice(C.errorsTestProblem);
    } finally {
      setSendingTest(false);
    }
  };

  const versions = data?.availableVersions ?? [defaultVersion];

  return (
    <ConsoleFrame heading={C.errorsHeading}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[70ch] font-body text-[15px] text-text">{C.errorsLead}</p>
        <Button
          type="button"
          variant="secondary"
          disabled={sendingTest}
          onClick={() => void sendTestErrors()}
          data-testid="errors-send-test-btn"
        >
          {sendingTest ? C.errorsSendingTest : C.errorsSendTest}
        </Button>
      </div>

      {testNotice && (
        <p className="font-body text-[14px] font-semibold text-ink" role="status">
          {testNotice}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-4 rounded-[var(--radius-md)] border border-line bg-surface p-3">
        <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-text">
          <span>{C.errorsFilterStatus}</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ErrorGroupStatus | "all")}
            className="min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface px-3 font-body text-[14px] text-ink ui-focus-ring"
          >
            <option value="open">{C.errorsStatusOpen}</option>
            <option value="resolved">{C.errorsStatusResolved}</option>
            <option value="ignored">{C.errorsStatusIgnored}</option>
            <option value="all">{C.errorsAllStatuses}</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-text">
          <span>{C.errorsFilterSource}</span>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as ErrorSource | "all")}
            className="min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface px-3 font-body text-[14px] text-ink ui-focus-ring"
          >
            <option value="all">{C.errorsAllSources}</option>
            <option value="server">{C.errorsSourceServer}</option>
            <option value="client">{C.errorsSourceClient}</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-text">
          <span>{C.errorsFilterSinceVersion}</span>
          <select
            value={sinceVersion}
            onChange={(e) => setSinceVersion(e.target.value)}
            className="min-h-[44px] rounded-[var(--radius-sm)] border border-line bg-surface px-3 font-body text-[14px] text-ink ui-focus-ring"
          >
            {versions.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
            <option value="all">{C.errorsAllVersions}</option>
          </select>
        </label>
      </div>

      {error && (
        <p className="font-body text-[14px] font-bold text-rose" role="alert">
          {C.loadError}
        </p>
      )}
      {!error && !data && <p className="font-body text-[14px] text-text">{C.loading}</p>}

      {data && data.groups.length === 0 && (
        <p className="font-body text-[14px] text-text">{C.errorsNone}</p>
      )}

      {data && data.groups.length > 0 && (
        <DataTable
          caption={C.errorsHeading}
          headers={[
            C.errorsColError,
            C.errorsColSource,
            C.errorsColCount,
            C.errorsColRoute,
            C.errorsColVersions,
            C.errorsColFirstSeen,
            C.errorsColLastSeen,
            C.errorsColStatus,
            C.errorsColActions,
          ]}
        >
          {data.groups.map((g) => (
            <tr key={g.id} className="border-t border-line align-top">
              <td className="px-3 py-2 max-w-[34ch]">
                <Link
                  href={`/console/errors/${encodeURIComponent(g.id)}`}
                  prefetch={false}
                  className="font-bold text-primary underline ui-focus-ring"
                >
                  {g.name}
                </Link>
                {g.reopenedAt && (
                  <span className="ml-2 inline-block rounded border border-feedback-line bg-orange-soft px-1.5 py-0.5 text-[11px] font-bold text-orange-ink">
                    {C.errorsCameBack}
                  </span>
                )}
                <p className="mt-0.5 text-[12px] text-text break-words">{g.message}</p>
              </td>
              <td className="px-3 py-2 whitespace-nowrap">{g.source}</td>
              <td className="px-3 py-2 whitespace-nowrap font-bold">{g.count}</td>
              <td className="px-3 py-2 whitespace-nowrap font-mono text-[12px]">{g.topRoute}</td>
              <td className="px-3 py-2 whitespace-nowrap font-mono text-[12px]">
                {g.appVersions.join(", ")}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-[12px]">
                {new Date(g.firstSeen).toLocaleString()}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-[12px]">
                {new Date(g.lastSeen).toLocaleString()}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">{g.status}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                <div className="flex flex-wrap gap-1.5">
                  {g.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={busyGroupId === g.id}
                      onClick={() => void updateStatus(g.id, "resolved")}
                      className="min-h-[44px] rounded border border-line bg-surface px-2.5 text-[12px] font-bold text-ink hover:bg-surface-2 cursor-pointer ui-focus-ring"
                    >
                      {C.errorsActionResolve}
                    </button>
                  )}
                  {g.status !== "ignored" && (
                    <button
                      type="button"
                      disabled={busyGroupId === g.id}
                      onClick={() => void updateStatus(g.id, "ignored")}
                      className="min-h-[44px] rounded border border-line bg-surface px-2.5 text-[12px] font-bold text-text hover:bg-surface-2 cursor-pointer ui-focus-ring"
                    >
                      {C.errorsActionIgnore}
                    </button>
                  )}
                  {g.status !== "open" && (
                    <button
                      type="button"
                      disabled={busyGroupId === g.id}
                      onClick={() => void updateStatus(g.id, "open")}
                      className="min-h-[44px] rounded border border-line bg-surface px-2.5 text-[12px] font-bold text-ink hover:bg-surface-2 cursor-pointer ui-focus-ring"
                    >
                      {C.errorsActionReopen}
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
    </ConsoleFrame>
  );
}
