import type { ErrorRole } from "@gaps/contracts";
import { messageKeyFor, textForKey } from "./server-errors";
import { NextResponse } from "next/server";
import { acquiringStackFrames, dbTimeoutKind, isPoolAcquireTimeout } from "@gaps/db";
import { ZodError } from "zod";
import { AuthError } from "./auth/service";
import { recordErrorBackground } from "./errors/recorder";
import { log } from "./log";

export interface ErrorResponseContext {
  readonly route?: string;
  readonly method?: string;
  readonly role?: ErrorRole;
  readonly userAgent?: string | null;
}

interface HttpServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;
}

const KNOWN_SERVICE_ERROR_NAMES = new Set([
  "LessonServiceError",
  "EngineError",
  "AuthError",
  "WorldServiceError",
  "DisputeError",
  "PackReviewError",
  "TeacherServiceError",
  "AdminConsoleError",
  "ClassJoinError",
  "ClassApprovalError",
  "BudgetError",
  "SolveChatError",
]);

function isHttpServiceError(err: unknown): err is HttpServiceError {
  return (
    err instanceof Error &&
    KNOWN_SERVICE_ERROR_NAMES.has(err.name) &&
    "statusCode" in err &&
    "code" in err &&
    typeof (err as { statusCode: unknown }).statusCode === "number" &&
    typeof (err as { code: unknown }).code === "string"
  );
}

const SQL_OR_SECRET_RE =
  /failed query:|params:|postgres(?:ql)?:\/\/|bearer\s+\S+|sk-[a-z0-9_-]+|select\s+.+\s+from\s+|insert\s+into\s+|update\s+.+\s+set\s+|delete\s+from\s+/i;

function extractSafeCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === "string" && /^[A-Z0-9_]{2,40}$/i.test(direct)) {
    return direct;
  }
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === "string" && /^[A-Z0-9_]{2,40}$/i.test(causeCode)) {
      return causeCode;
    }
  }
  return undefined;
}

/**
 * Extracts safe diagnostic metadata for structured error logs without exposing
 * SQL queries, bound parameters, database URLs, secrets, or raw student text.
 */
export function sanitizeErrorForLog(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) {
    return { errorName: typeof err, summary: "Non-Error thrown" };
  }

  const errObj = err as unknown as Record<string, unknown>;
  const hasSqlFields = "query" in errObj || "params" in errObj;
  const causeObj =
    err.cause && typeof err.cause === "object" ? (err.cause as Record<string, unknown>) : null;
  const causeHasSqlFields = Boolean(causeObj && ("query" in causeObj || "params" in causeObj));

  const safeCode = extractSafeCode(err);
  let summary: string;
  if (hasSqlFields || causeHasSqlFields || SQL_OR_SECRET_RE.test(err.message)) {
    summary = "Database or sensitive error (details redacted)";
  } else {
    summary = err.message.slice(0, 160);
  }

  return {
    errorName: err.name,
    ...(safeCode ? { errorCode: safeCode } : {}),
    summary,
  };
}

/** An error body; learner copy from en.json also carries its key for the screen to render. */
function errorBody(
  code: string,
  message: string,
): { code: string; message: string; messageKey?: string } {
  const messageKey = messageKeyFor(message);
  return messageKey ? { code, message, messageKey } : { code, message };
}

export function errorResponse(err: unknown, ctx?: ErrorResponseContext): NextResponse {
  if (err instanceof AuthError) {
    return NextResponse.json(
      { error: errorBody(err.code, err.message) },
      { status: err.statusCode },
    );
  }

  if (isHttpServiceError(err)) {
    if (err.statusCode >= 500) {
      log.error("api.service_error", {
        ...sanitizeErrorForLog(err),
        statusCode: err.statusCode,
        serviceCode: err.code,
      });
      recordErrorBackground({
        source: "server",
        error: err,
        route: ctx?.route,
        method: ctx?.method,
        statusCode: err.statusCode,
        role: ctx?.role,
        userAgent: ctx?.userAgent,
      });
      return NextResponse.json(
        { error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
        { status: err.statusCode },
      );
    }
    return NextResponse.json(
      { error: errorBody(err.code, err.message) },
      { status: err.statusCode },
    );
  }

  if (err instanceof ZodError) {
    // Contracts name learner copy by en.json key; the first such issue is what the learner sees.
    const keyed = err.issues.find((i) => textForKey(i.message) !== null);
    if (keyed) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: textForKey(keyed.message),
            messageKey: keyed.message,
          },
        },
        { status: 400 },
      );
    }
    const message = err.issues.map((i) => i.message).join("; ");
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: message || "Invalid input" } },
      { status: 400 },
    );
  }

  // The pool had no free connection within DB_POOL_ACQUIRE_TIMEOUT_MS (db-timeouts.ts): fail
  // fast with the waiting code's stack frames (never the message: it carries SQL values).
  if (isPoolAcquireTimeout(err)) {
    log.error("db.pool_timeout", {
      ...sanitizeErrorForLog(err),
      acquiringStack: acquiringStackFrames(err),
    });
    recordErrorBackground({
      source: "server",
      error: err,
      route: ctx?.route,
      method: ctx?.method,
      statusCode: 503,
      role: ctx?.role,
      userAgent: ctx?.userAgent,
    });
    return NextResponse.json(
      { error: { code: "DB_POOL_TIMEOUT", message: "The server is busy. Please try again." } },
      { status: 503, headers: { "Retry-After": "1" } },
    );
  }

  // A stuck lock or runaway statement hit the connection limits (db-timeouts.ts): fail fast and
  // say so, rather than a generic 500. Retrying is safe (every retryable write is idempotent).
  const timeout = dbTimeoutKind(err);
  if (timeout) {
    log.error(timeout === "lock_timeout" ? "db.lock_timeout" : "db.statement_timeout", {
      ...sanitizeErrorForLog(err),
    });
    recordErrorBackground({
      source: "server",
      error: err,
      route: ctx?.route,
      method: ctx?.method,
      statusCode: 503,
      role: ctx?.role,
      userAgent: ctx?.userAgent,
    });
    return NextResponse.json(
      {
        error: {
          code: timeout === "lock_timeout" ? "DB_LOCK_TIMEOUT" : "DB_STATEMENT_TIMEOUT",
          message: "The server is busy. Please try again.",
        },
      },
      { status: 503, headers: { "Retry-After": "1" } },
    );
  }

  log.error("api.unhandled_error", sanitizeErrorForLog(err));
  recordErrorBackground({
    source: "server",
    error: err,
    route: ctx?.route,
    method: ctx?.method,
    statusCode: 500,
    role: ctx?.role,
    userAgent: ctx?.userAgent,
  });
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 },
  );
}
