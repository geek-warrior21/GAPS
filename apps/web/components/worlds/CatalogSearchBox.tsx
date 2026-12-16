"use client";

import React, { useState } from "react";
import type { CatalogSearchResponse } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import worldsMessages from "@/messages/groups/worlds.json";
import { WorldIcon } from "./WorldIcon";

// Only the message groups this file renders (student routes ship only these).
const messages = { worlds: worldsMessages };

const S = messages.worlds.catalogSearch;

/**
 * A3 (E3.3): for learners under 13 on their own rules, "What do you want to learn?" searches the
 * lessons already in Gaps. Nothing typed here reaches a model.
 */
export function CatalogSearchBox({
  disabled,
  onPick,
  testIdPrefix = "catalog-search",
}: {
  readonly disabled?: boolean;
  readonly onPick: (courseId: string, title?: string) => void;
  readonly testIdPrefix?: string;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogSearchResponse["results"] | null>(null);
  const [state, setState] = useState<"idle" | "searching" | "error">("idle");

  const search = async () => {
    const q = query.trim();
    if (q.length < 2) return;
    setState("searching");
    try {
      const res = await fetch(`/api/v1/catalog/search?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error(`catalog search ${res.status}`);
      setResults(((await res.json()) as CatalogSearchResponse).results);
      setState("idle");
    } catch {
      setState("error");
    }
  };

  return (
    <div className="space-y-3">
      <form
        role="search"
        className="flex flex-col sm:flex-row gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <label className="flex-1 space-y-1.5">
          <span className="font-body text-sm font-semibold text-ink">{S.label}</span>
          <input
            type="search"
            data-testid={`${testIdPrefix}-input`}
            value={query}
            maxLength={120}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={S.placeholder}
            className="w-full min-h-[48px] px-4 py-3 bg-surface-2 border-2 border-line rounded-xl text-ink font-body font-bold text-base focus:border-primary ui-focus-ring"
          />
        </label>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={disabled || state === "searching" || query.trim().length < 2}
          data-testid={`${testIdPrefix}-submit`}
        >
          {S.submit}
        </Button>
      </form>
      {state === "error" ? (
        <p role="alert" className="font-body text-[14px] text-orange-ink">
          {S.error}
        </p>
      ) : null}
      {results !== null ? (
        results.length === 0 ? (
          <p role="status" className="font-body text-[14px] text-ink">
            {S.none}
          </p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label={S.resultsLabel}>
            {results.map((r) => (
              <li key={r.courseId}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(r.courseId, r.title)}
                  data-testid={`${testIdPrefix}-result`}
                  className="flex w-full min-h-[44px] items-center gap-3 rounded-[var(--radius-md)] border border-line bg-surface px-3 py-2 text-left font-body hover:bg-primary-soft cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  <WorldIcon icon={r.icon} size={20} />
                  <span className="flex flex-col">
                    <span className="text-[15px] font-bold text-ink">{r.title}</span>
                    <span className="text-[13px] text-muted">{r.description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
