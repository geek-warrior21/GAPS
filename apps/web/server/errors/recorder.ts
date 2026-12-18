import type { ErrorRole, ErrorSource } from "@gaps/contracts";
import {
  and,
  desc,
  eq,
  errorEvents,
  errorGroups,
  getDb,
  inArray,
  sql,
  type DbClient,
} from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { APP_VERSION } from "../env";
import { log } from "../log";
import {
  computeErrorFingerprint,
  ERROR_MESSAGE_MAX_BYTES,
  ERROR_STACK_MAX_BYTES,
  parseCoarseUserAgent,
  scrubErrorText,
  scrubRoutePath,
} from "./scrub";

export const MAX_EVENTS_PER_GROUP = 50;
const MAX_APP_VERSIONS_PER_GROUP = 20;

export function readErrorsMaxPerMinute(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const n = Number.parseInt(env.ERRORS_MAX_PER_MINUTE?.trim() ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return 120;
  return Math.min(n, 10_000);
}

export function readErrorsRetentionDays(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env.ERRORS_RETENTION_DAYS?.trim();
  if (!raw) return 30;
  if (!/^\d+$/.test(raw)) return 30;
  const days = Number(raw);
  return days === 0 ? 0 : Math.max(1, Math.min(days, 3650));
}

export function readErrorsDegradedPerHour(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const n = Number.parseInt(env.ERRORS_DEGRADED_PER_HOUR?.trim() ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(n, 100_000);
}

let minuteStamps: number[] = [];
let lastCapWarnAt = 0;

export function resetErrorRecorderForTests(): void {
  minuteStamps = [];
  lastCapWarnAt = 0;
}

function allowUnderMinuteCap(nowMs: number, limit: number): boolean {
  const cutoff = nowMs - 60_000;
  minuteStamps = minuteStamps.filter((t) => t > cutoff);
  if (minuteStamps.length >= limit) {
    if (nowMs - lastCapWarnAt >= 15_000) {
      lastCapWarnAt = nowMs;
      log.warn("errors.rate_capped", { limitPerMinute: limit });
    }
    return false;
  }
  minuteStamps.push(nowMs);
  return true;
}

export interface RecordErrorInput {
  readonly source: ErrorSource;
  readonly error?: unknown;
  readonly name?: string;
  readonly message?: string;
  readonly stack?: string;
  readonly route?: string;
  readonly method?: string | null;
  readonly statusCode?: number | null;
  readonly appVersion?: string;
  readonly role?: ErrorRole;
  readonly userAgent?: string | null;
}

export interface RecordErrorDeps {
  readonly db?: DbClient;
  readonly now?: () => Date;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function extractRawErrorDetails(input: RecordErrorInput): {
  name: string;
  message: string;
  stack: string;
} {
  const err = input.error;
  if (err instanceof Error) {
    return {
      name: input.name || err.name || "Error",
      message: input.message || err.message || err.name || "Error",
      stack: input.stack ?? err.stack ?? `${err.name}: ${err.message}`,
    };
  }
  if (err !== undefined && err !== null) {
    const raw = typeof err === "string" ? err : String(err);
    return {
      name: input.name || "Error",
      message: input.message || raw || "Unknown error",
      stack: input.stack ?? raw,
    };
  }
  return {
    name: input.name || "Error",
    message: input.message || "Unknown error",
    stack: input.stack ?? "",
  };
}

/**
 * Records an error group + event in PostgreSQL. Never throws and falls back to structured
 * server logging if the database is unavailable.
 */
export async function recordError(
  input: RecordErrorInput,
  deps: RecordErrorDeps = {},
): Promise<{ readonly recorded: boolean; readonly groupId?: string }> {
  const now = (deps.now ?? (() => new Date()))();
  const env = deps.env ?? process.env;
  const maxPerMinute = readErrorsMaxPerMinute(env);

  if (!allowUnderMinuteCap(now.getTime(), maxPerMinute)) {
    return { recorded: false };
  }

  const raw = extractRawErrorDetails(input);
  const name = scrubErrorText(raw.name, 120) || "Error";
  const message = scrubErrorText(raw.message, ERROR_MESSAGE_MAX_BYTES) || name;
  const stack = scrubErrorText(raw.stack, ERROR_STACK_MAX_BYTES);
  const route = scrubRoutePath(input.route);
  const appVersion = (input.appVersion || APP_VERSION).trim().slice(0, 64) || APP_VERSION;
  const role: ErrorRole = input.role ?? "signed_out";
  const method = input.method ? input.method.toUpperCase().slice(0, 16) : null;
  const statusCode =
    typeof input.statusCode === "number" && Number.isInteger(input.statusCode)
      ? input.statusCode
      : null;
  const { browserFamily, osFamily } = parseCoarseUserAgent(input.userAgent, input.source);
  const fingerprint = computeErrorFingerprint(input.source, name, stack || message);

  try {
    const db = deps.db ?? getDb();
    const groupId = `erg_${makeUlid(now.getTime(), cryptoRng)}`;
    const eventId = `ere_${makeUlid(now.getTime(), cryptoRng)}`;

    const savedGroupId = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: errorGroups.id,
          status: errorGroups.status,
          appVersions: errorGroups.appVersions,
        })
        .from(errorGroups)
        .where(eq(errorGroups.fingerprint, fingerprint))
        .limit(1);

      let targetGroupId: string;
      if (!existing) {
        const [inserted] = await tx
          .insert(errorGroups)
          .values({
            id: groupId,
            fingerprint,
            source: input.source,
            name,
            message,
            firstSeen: now,
            lastSeen: now,
            count: 1,
            firstAppVersion: appVersion,
            lastAppVersion: appVersion,
            appVersions: [appVersion],
            topRoute: route,
            status: "open",
          })
          .onConflictDoUpdate({
            target: errorGroups.fingerprint,
            set: {
              lastSeen: now,
              lastAppVersion: appVersion,
              topRoute: route,
              message,
              count: sql`${errorGroups.count} + 1`,
              status: sql`CASE WHEN ${errorGroups.status} = 'resolved' THEN 'open' ELSE ${errorGroups.status} END`,
              reopenedAt: sql`CASE WHEN ${errorGroups.status} = 'resolved' THEN ${now.toISOString()}::timestamptz ELSE ${errorGroups.reopenedAt} END`,
              resolvedAt: sql`CASE WHEN ${errorGroups.status} = 'resolved' THEN NULL ELSE ${errorGroups.resolvedAt} END`,
            },
          })
          .returning({ id: errorGroups.id });
        targetGroupId = inserted?.id ?? groupId;
      } else {
        targetGroupId = existing.id;
        const versions = Array.isArray(existing.appVersions) ? existing.appVersions : [];
        const nextVersions = versions.includes(appVersion)
          ? versions
          : [...versions, appVersion].slice(-MAX_APP_VERSIONS_PER_GROUP);
        const reopening = existing.status === "resolved";
        await tx
          .update(errorGroups)
          .set({
            lastSeen: now,
            lastAppVersion: appVersion,
            appVersions: nextVersions,
            topRoute: route,
            message,
            count: sql`${errorGroups.count} + 1`,
            ...(reopening ? { status: "open", reopenedAt: now, resolvedAt: null } : {}),
          })
          .where(eq(errorGroups.id, existing.id));
      }

      await tx.insert(errorEvents).values({
        id: eventId,
        groupId: targetGroupId,
        occurredAt: now,
        route,
        method,
        statusCode,
        appVersion,
        role,
        browserFamily,
        osFamily,
        stack,
      });

      const staleEvents = await tx
        .select({ id: errorEvents.id })
        .from(errorEvents)
        .where(eq(errorEvents.groupId, targetGroupId))
        .orderBy(desc(errorEvents.occurredAt), desc(errorEvents.id))
        .offset(MAX_EVENTS_PER_GROUP);

      if (staleEvents.length > 0) {
        await tx.delete(errorEvents).where(
          and(
            eq(errorEvents.groupId, targetGroupId),
            inArray(
              errorEvents.id,
              staleEvents.map((e) => e.id),
            ),
          ),
        );
      }

      return targetGroupId;
    });

    return { recorded: true, groupId: savedGroupId };
  } catch (err) {
    log.error("errors.recorder_fallback", {
      source: input.source,
      name,
      route,
      statusCode,
      errName: err instanceof Error ? err.name : typeof err,
    });
    return { recorded: false };
  }
}

const pendingRecords = new Set<Promise<unknown>>();

/** Fire-and-forget wrapper used on request/worker paths so error recording never blocks a response. */
export function recordErrorBackground(input: RecordErrorInput, deps: RecordErrorDeps = {}): void {
  const promise = recordError(input, deps)
    .catch(() => undefined)
    .finally(() => {
      pendingRecords.delete(promise);
    });
  pendingRecords.add(promise);
}

/** Test helper: waits for any in-flight background error writes to finish. */
export async function flushPendingErrorRecords(): Promise<void> {
  while (pendingRecords.size > 0) {
    await Promise.all([...pendingRecords]);
  }
}
