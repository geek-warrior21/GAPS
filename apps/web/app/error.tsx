"use client";

import { useEffect } from "react";
import Link from "next/link";
import { reportClientError } from "@/lib/client-error-reporter";
import copy from "@/messages/groups/errorBoundary.json";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    reportClientError({
      name: error.name || "Error",
      message: error.message || "Unexpected render error",
      stack: error.stack,
      kind: "react_boundary",
    });
  }, [error]);

  return (
    <main className="min-h-screen bg-ground px-4 py-12 flex items-center justify-center">
      <div className="w-full max-w-md rounded-[20px] border-2 border-line bg-surface p-6 space-y-4">
        <h1 className="font-display text-[24px] font-bold text-ink">{copy.heading}</h1>
        <p className="font-body text-[15px] leading-relaxed text-text">{copy.body}</p>
        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-primary px-4 py-2 font-body text-[15px] font-bold text-surface cursor-pointer ui-focus-ring"
          >
            {copy.tryAgain}
          </button>
          <Link
            href="/home"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-line bg-surface-2 px-4 py-2 font-body text-[15px] font-bold text-ink ui-focus-ring"
          >
            {copy.goHome}
          </Link>
        </div>
      </div>
    </main>
  );
}
