"use client";

import React, { useMemo, useState } from "react";
import type { AdminFeedbackListResponse } from "@gaps/contracts";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;
const FIELD =
  "ui-focus-ring h-[40px] rounded-[10px] border-2 border-line bg-surface px-3 font-body text-[14px] text-ink";

export function FeedbackConsoleClient() {
  const [rating, setRating] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (rating) params.set("rating", rating);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [rating, from, to]);

  const csvHref = `/api/v1/admin/feedback${query ? `${query}&format=csv` : "?format=csv"}`;
  const { data, error } = useApi<AdminFeedbackListResponse>(`/api/v1/admin/feedback${query}`);

  return (
    <ConsoleFrame heading={C.feedbackHeading}>
      <p className="font-body text-[15px] text-text">{C.feedbackLead}</p>

      <div className="flex flex-wrap items-end gap-3" data-testid="feedback-filters">
        <label className="space-y-1 font-body text-[13px] font-semibold text-text">
          <span className="block">{C.feedbackRating}</span>
          <select
            className={FIELD}
            value={rating}
            onChange={(e) => setRating(e.target.value)}
            data-testid="feedback-filter-rating"
          >
            <option value="">{C.any}</option>
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="4">4</option>
            <option value="5">5</option>
          </select>
        </label>

        <label className="space-y-1 font-body text-[13px] font-semibold text-text">
          <span className="block">{C.feedbackFrom}</span>
          <input
            type="date"
            className={FIELD}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            data-testid="feedback-filter-from"
          />
        </label>

        <label className="space-y-1 font-body text-[13px] font-semibold text-text">
          <span className="block">{C.feedbackTo}</span>
          <input
            type="date"
            className={FIELD}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            data-testid="feedback-filter-to"
          />
        </label>

        <a
          href={csvHref}
          className="ui-focus-ring inline-flex h-[40px] items-center rounded-[10px] border-2 border-line bg-surface px-4 font-body text-[14px] font-bold text-primary"
          data-testid="feedback-export-csv"
        >
          {C.feedbackExportCsv}
        </a>
      </div>

      {error && (
        <p className="font-body text-[14px] font-bold text-rose" role="alert">
          {C.loadError}
        </p>
      )}
      {!error && !data && <p className="font-body text-[14px] text-text">{C.loading}</p>}
      {data && data.items.length === 0 && (
        <p className="font-body text-[14px] text-text">{C.feedbackNone}</p>
      )}
      {data && data.items.length > 0 && (
        <DataTable
          caption={C.feedbackHeading}
          headers={[
            C.feedbackColCreated,
            C.feedbackColRating,
            C.feedbackColNote,
            C.feedbackColRoute,
            C.feedbackColSession,
            C.feedbackColVersion,
          ]}
        >
          {data.items.map((item) => (
            <tr key={item.id} className="border-t border-line">
              <td className="px-3 py-2 whitespace-nowrap">
                {new Date(item.createdAt).toLocaleString()}
              </td>
              <td className="px-3 py-2">{item.rating}</td>
              <td className="px-3 py-2">{item.note ?? "—"}</td>
              <td className="px-3 py-2">{item.route}</td>
              <td className="px-3 py-2">{item.sessionId ?? "—"}</td>
              <td className="px-3 py-2">{item.appVersion}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </ConsoleFrame>
  );
}
