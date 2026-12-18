"use client";

export interface ClientErrorPayload {
  readonly name?: string;
  readonly message: string;
  readonly stack?: string;
  readonly route?: string;
  readonly appVersion?: string;
  readonly filename?: string;
  readonly kind?: "window_error" | "unhandled_rejection" | "react_boundary" | "test";
}

const MAX_REPORTS_PER_PAGE = 10;
const EXT_RE = /^(chrome|moz|safari|safari-web|edge)-extension:\/\//i;
let sentCount = 0;

export function isIgnoredClientError(
  filename: string | undefined,
  message: string,
  stack?: string,
): boolean {
  if (filename && EXT_RE.test(filename)) return true;
  if (/^script error\.?$/i.test(message.trim()) && !stack) return true;
  if (
    typeof window !== "undefined" &&
    filename &&
    (filename.startsWith("http://") || filename.startsWith("https://"))
  ) {
    try {
      if (new URL(filename).origin !== window.location.origin) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function reportClientError(
  payload: ClientErrorPayload,
  opts?: { readonly bypassCap?: boolean },
): void {
  if (typeof window === "undefined") return;
  if (!opts?.bypassCap && sentCount >= MAX_REPORTS_PER_PAGE) return;
  if (isIgnoredClientError(payload.filename, payload.message, payload.stack)) return;

  sentCount += 1;
  const body = JSON.stringify({
    name: (payload.name || "Error").slice(0, 120),
    message: (payload.message || "Client error").slice(0, 2000),
    ...(payload.stack ? { stack: payload.stack.slice(0, 10_000) } : {}),
    route: payload.route ?? window.location.pathname,
    ...(payload.appVersion ? { appVersion: payload.appVersion } : {}),
    ...(payload.filename ? { filename: payload.filename.slice(0, 500) } : {}),
    ...(payload.kind ? { kind: payload.kind } : {}),
  });

  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/v1/client-errors", blob)) return;
    }
    void fetch("/api/v1/client-errors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
    })
      .then((res) => res.arrayBuffer().catch(() => undefined))
      .catch(() => undefined);
  } catch {
    // never throw from error reporter
  }
}

export function installClientErrorListeners(appVersion: string): () => void {
  const onError = (event: ErrorEvent) => {
    const err = event.error instanceof Error ? event.error : null;
    reportClientError({
      name: err?.name || "Error",
      message: err?.message || event.message || "Window error",
      stack: err?.stack,
      filename: event.filename || undefined,
      appVersion,
      kind: "window_error",
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const err = reason instanceof Error ? reason : null;
    reportClientError({
      name: err?.name || "UnhandledRejection",
      message: err?.message || (typeof reason === "string" ? reason : "Unhandled rejection"),
      stack: err?.stack,
      appVersion,
      kind: "unhandled_rejection",
    });
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
