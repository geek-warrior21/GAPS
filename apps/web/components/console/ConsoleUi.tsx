"use client";

import React from "react";
import Link from "next/link";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

/** Shared frame for Pilot Console pages: title, section navigation and content. */
export function ConsoleFrame({
  heading,
  children,
}: {
  readonly heading: string;
  readonly children: React.ReactNode;
}) {
  const links = [
    ["/console/plans", C.navPlans],
    ["/console/packs", C.navPacks],
    ["/console/intel", C.navIntel],
    ["/console/components", C.navComponents],
    ["/console/classes", C.navClasses],
    ["/console/invites", C.navInvites],
    ["/console/review", C.navReview],
    ["/console/catalog", C.navCatalog],
    ["/console/feedback", C.navFeedback],
    ["/console/errors", C.navErrors],
    ["/console/pilot", C.navPilot],
    ["/console/staff", C.navStaff],
  ] as const;
  return (
    <main className="mx-auto max-w-6xl px-4 py-6 space-y-5">
      <header className="space-y-3">
        <p className="font-body text-[13px] font-bold text-muted">{C.title}</p>
        <nav aria-label={C.title} className="flex flex-wrap gap-2">
          {links.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-md)] border border-line bg-surface px-3 font-body text-[14px] font-semibold text-ink ui-focus-ring"
            >
              {label}
            </Link>
          ))}
        </nav>
        <h1 className="font-display text-[26px] font-bold text-ink">{heading}</h1>
      </header>
      {children}
    </main>
  );
}

/** Read-only JSON view for snapshots, plans, validation and reports. */
export function JsonBlock({ label, value }: { readonly label: string; readonly value: unknown }) {
  return (
    <section className="space-y-1">
      <h2 className="font-body text-[15px] font-bold text-ink">{label}</h2>
      <pre
        tabIndex={0}
        aria-label={label}
        className="max-h-80 overflow-auto rounded-[var(--radius-md)] border border-line bg-surface-2 p-3 font-mono text-[12px] text-ink ui-focus-ring"
      >
        {JSON.stringify(value ?? null, null, 2)}
      </pre>
    </section>
  );
}

/** Generic data table wrapper (scrolls horizontally on narrow screens). */
export function DataTable({
  caption,
  headers,
  children,
}: {
  readonly caption: string;
  readonly headers: readonly string[];
  readonly children: React.ReactNode;
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={caption}
      className="overflow-x-auto rounded-[var(--radius-md)] border border-line bg-surface ui-focus-ring"
    >
      <table className="w-full text-left font-body text-[13px] text-ink">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-surface-2">
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-bold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Loads JSON from an API path for a client page; returns data, error and a reload function. */
export function useApi<T>(path: string | null): {
  readonly data: T | null;
  readonly error: boolean;
  readonly reload: () => void;
} {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState(false);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!path) return;
    let active = true;
    void fetch(path)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as T;
      })
      .then((json) => {
        if (!active) return;
        setError(false);
        setData(json);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [path, tick]);
  return { data, error, reload: () => setTick((n) => n + 1) };
}
