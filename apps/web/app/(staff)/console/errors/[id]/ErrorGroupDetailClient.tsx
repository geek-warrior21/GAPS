"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { AdminErrorGroupDetailResponse, ErrorGroupStatus } from "@gaps/contracts";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

export function ErrorGroupDetailClient({ groupId }: { readonly groupId: string }) {
  const { data, error, reload } = useApi<AdminErrorGroupDetailResponse>(
    `/api/v1/admin/errors/${encodeURIComponent(groupId)}`,
  );
  const [busy, setBusy] = useState(false);

  const setStatus = async (status: ErrorGroupStatus) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/errors/${encodeURIComponent(groupId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      await res.arrayBuffer().catch(() => undefined);
      reload();
    } finally {
      setBusy(false);
    }
  };

  const group = data?.group;

  return (
    <ConsoleFrame heading={group ? `${group.name} (${group.source})` : C.errorsHeading}>
      <div>
        <Link
          href="/console/errors"
          prefetch={false}
          className="inline-flex min-h-[44px] items-center font-body text-[14px] font-bold text-primary underline ui-focus-ring"
        >
          {C.errorsBackToList}
        </Link>
      </div>

      {error && (
        <p className="font-body text-[14px] font-bold text-rose" role="alert">
          {C.loadError}
        </p>
      )}
      {!error && !data && <p className="font-body text-[14px] text-text">{C.loading}</p>}

      {group && data && (
        <div className="space-y-5">
          <div className="rounded-[var(--radius-md)] border border-line bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="font-body text-[15px] font-bold text-ink">{group.message}</p>
                <p className="font-body text-[13px] text-text">
                  {C.errorsColStatus}: <strong>{group.status}</strong>
                  {group.reopenedAt ? ` (${C.errorsCameBack})` : ""} · {C.errorsColCount}:{" "}
                  <strong>{group.count}</strong> · {C.errorsColVersions}:{" "}
                  <span className="font-mono">{group.appVersions.join(", ")}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {group.status !== "resolved" && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void setStatus("resolved")}
                  >
                    {C.errorsActionResolve}
                  </Button>
                )}
                {group.status !== "ignored" && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void setStatus("ignored")}
                  >
                    {C.errorsActionIgnore}
                  </Button>
                )}
                {group.status !== "open" && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void setStatus("open")}
                  >
                    {C.errorsActionReopen}
                  </Button>
                )}
              </div>
            </div>
          </div>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.errorsDetailStack}</h2>
            {data.sampleStack ? (
              <pre
                tabIndex={0}
                className="max-h-80 overflow-auto rounded-[var(--radius-md)] border border-line bg-surface-2 p-3 font-mono text-[12px] text-ink ui-focus-ring"
              >
                {data.sampleStack}
              </pre>
            ) : (
              <p className="font-body text-[14px] text-text">{C.errorsDetailNoStack}</p>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.errorsDetailEvents}</h2>
            <DataTable
              caption={C.errorsDetailEvents}
              headers={[
                C.errorsEventColTime,
                C.errorsEventColRoute,
                C.errorsEventColMethod,
                C.errorsEventColVersion,
                C.errorsEventColDevice,
                C.errorsEventColRole,
              ]}
            >
              {data.events.map((ev) => (
                <tr key={ev.id} className="border-t border-line align-top">
                  <td className="px-3 py-2 whitespace-nowrap text-[12px]">
                    {new Date(ev.occurredAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[12px]">{ev.route}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-[12px]">
                    {ev.method ?? "—"} {ev.statusCode !== null ? `(${ev.statusCode})` : ""}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[12px]">
                    {ev.appVersion}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[12px]">
                    {ev.browserFamily} / {ev.osFamily}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[12px]">{ev.role}</td>
                </tr>
              ))}
            </DataTable>
          </section>
        </div>
      )}
    </ConsoleFrame>
  );
}
