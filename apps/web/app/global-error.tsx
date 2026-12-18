"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/client-error-reporter";
import copy from "@/messages/groups/errorBoundary.json";

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    reportClientError({
      name: error.name || "Error",
      message: error.message || "Unexpected global error",
      stack: error.stack,
      kind: "react_boundary",
    });
  }, [error]);

  return (
    <html lang="en">
      <body className="antialiased font-body text-text bg-ground min-h-screen px-4 py-12 flex items-center justify-center">
        <main className="w-full max-w-md rounded-[20px] border-2 border-line bg-surface p-6 space-y-4">
          <h1 className="font-display text-[24px] font-bold text-ink">{copy.heading}</h1>
          <p className="font-body text-[15px] leading-relaxed text-text">{copy.body}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={reset}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-primary px-4 py-2 font-body text-[15px] font-bold text-surface cursor-pointer"
            >
              {copy.tryAgain}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
