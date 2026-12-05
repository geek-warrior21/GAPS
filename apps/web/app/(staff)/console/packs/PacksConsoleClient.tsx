"use client";

import React from "react";
import Link from "next/link";
import type { AdminPacksListResponse } from "@gaps/contracts";
import { ConsoleFrame, DataTable, JsonBlock, useApi } from "@/components/console/ConsoleUi";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

export function PacksConsoleClient() {
  const { data, error } = useApi<AdminPacksListResponse>("/api/v1/admin/packs");
  return (
    <ConsoleFrame heading={C.packsHeading}>
      {error ? <p role="alert">{C.loadError}</p> : null}
      {!data && !error ? <p role="status">{C.loading}</p> : null}
      {data && data.packs.length === 0 ? <p>{C.noPacks}</p> : null}
      {data && data.packs.length > 0 ? (
        <DataTable
          caption={C.packsHeading}
          headers={[
            C.colPack,
            C.colConcept,
            C.colTier,
            C.colReview,
            C.colItems,
            C.colDisputes,
            C.colStaffFlags,
          ]}
        >
          {data.packs.map((p) => (
            <tr key={p.id} className="border-t border-line" data-testid="pack-row">
              <td className="px-3 py-2">
                <Link
                  href={`/console/packs/${p.id}`}
                  prefetch={false}
                  className="font-semibold text-primary-deep underline"
                  data-testid={`pack-link-${p.id}`}
                >
                  {p.courseTitle ?? p.id}
                </Link>
              </td>
              <td className="px-3 py-2">{p.conceptTitle ?? p.conceptId}</td>
              <td className="px-3 py-2">{p.tier}</td>
              <td className="px-3 py-2">{p.reviewStatus}</td>
              <td className="px-3 py-2">
                {p.activeCount} / {p.itemsCount}
              </td>
              <td className="px-3 py-2">{p.disputesCount}</td>
              <td className="px-3 py-2" data-testid={`pack-staff-flags-${p.id}`}>
                {p.staffFlagsCount ?? 0}
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
      {data ? <JsonBlock label={C.regradeJobs} value={data.regradeSummary} /> : null}
    </ConsoleFrame>
  );
}
