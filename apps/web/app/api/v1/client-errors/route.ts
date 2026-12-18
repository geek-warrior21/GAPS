import { NextResponse } from "next/server";
import { ClientErrorReportSchema, type ErrorRole } from "@gaps/contracts";
import { getPrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { clientAddress, createRateLimiter } from "@/server/auth/rate-limit";
import { recordErrorBackground } from "@/server/errors/recorder";

export const dynamic = "force-dynamic";

export const CLIENT_ERROR_MAX_BODY_BYTES = 16 * 1024;
export const clientErrorsIpLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

const EXTENSION_PREFIXES = [
  "chrome-extension://",
  "moz-extension://",
  "safari-extension://",
  "safari-web-extension://",
  "edge-extension://",
];

function isExtensionOrForeignOrigin(
  req: Request,
  filename: string | undefined,
  message: string,
  stack: string | undefined,
): boolean {
  const lowerFile = (filename ?? "").toLowerCase();
  if (EXTENSION_PREFIXES.some((p) => lowerFile.startsWith(p))) return true;
  if (
    stack &&
    EXTENSION_PREFIXES.some((p) => stack.toLowerCase().includes(p)) &&
    !stack.includes("/_next/")
  ) {
    return true;
  }
  if (/^script error\.?$/i.test(message.trim()) && (!stack || !stack.trim())) {
    return true;
  }
  if (lowerFile.startsWith("http://") || lowerFile.startsWith("https://")) {
    try {
      const fileOrigin = new URL(filename!).origin;
      const reqHost = req.headers.get("host");
      const reqProto = req.headers.get("x-forwarded-proto") || "http";
      const reqOrigin = reqHost ? `${reqProto}://${reqHost}` : new URL(req.url).origin;
      const appBase = process.env.APP_BASE_URL?.trim();
      const allowed = new Set<string>([reqOrigin]);
      if (appBase) {
        try {
          allowed.add(new URL(appBase).origin);
        } catch {
          // ignore invalid APP_BASE_URL
        }
      }
      if (!allowed.has(fileOrigin)) return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * POST /api/v1/client-errors: receives browser errors (including signed-out visitors).
 * Caps body at 16 KB, rate-limits per IP, ignores extensions/cross-origin errors, and scrubs before storage.
 */
export async function POST(req: Request): Promise<NextResponse> {
  if (req.headers.get("origin")) {
    try {
      assertSameOrigin(req);
    } catch {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Origin mismatch" } },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const limited = clientErrorsIpLimiter.hit(clientAddress(req));
  if (!limited.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Too many error reports" } },
      {
        status: 429,
        headers: { "Retry-After": String(limited.retryAfterSeconds), "Cache-Control": "no-store" },
      },
    );
  }

  const contentLength = Number.parseInt(req.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(contentLength) && contentLength > CLIENT_ERROR_MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: { code: "PAYLOAD_TOO_LARGE", message: "Error report exceeds 16 KB limit" } },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  let rawBody = "";
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Could not read body" } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (Buffer.byteLength(rawBody, "utf8") > CLIENT_ERROR_MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: { code: "PAYLOAD_TOO_LARGE", message: "Error report exceeds 16 KB limit" } },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = ClientErrorReportSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid error report" } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const data = parsed.data;
  if (isExtensionOrForeignOrigin(req, data.filename, data.message, data.stack)) {
    return NextResponse.json(
      { ok: true, ignored: true },
      { status: 202, headers: { "Cache-Control": "no-store" } },
    );
  }

  let role: ErrorRole = "signed_out";
  try {
    const principal = await getPrincipal(req);
    if (principal?.role === "student") role = "learner";
    else if (principal?.role === "staff_admin" || principal?.role === "teacher") role = "staff";
  } catch {
    role = "signed_out";
  }

  recordErrorBackground({
    source: "client",
    name: data.name,
    message: data.message,
    stack: data.stack ?? "",
    route: data.route,
    method: "CLIENT",
    statusCode: null,
    appVersion: data.appVersion,
    role,
    userAgent: req.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
