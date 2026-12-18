import {
  todayInKolkata,
  type AdminErrorGroupDetailResponse,
  type AdminErrorGroupsResponse,
  type ErrorGroupStatus,
  type ErrorGroupSummary,
  type ErrorRole,
  type ErrorSource,
} from "@gaps/contracts";
import { and, desc, eq, errorEvents, errorGroups, getDb, gte, sql, type DbClient } from "@gaps/db";
import { APP_VERSION } from "../env";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return a.localeCompare(b);
}

function toGroupSummary(row: typeof errorGroups.$inferSelect): ErrorGroupSummary {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    source: row.source as ErrorSource,
    name: row.name,
    message: row.message,
    firstSeen: row.firstSeen.toISOString(),
    lastSeen: row.lastSeen.toISOString(),
    count: row.count,
    firstAppVersion: row.firstAppVersion,
    lastAppVersion: row.lastAppVersion,
    appVersions: Array.isArray(row.appVersions) ? row.appVersions : [row.lastAppVersion],
    topRoute: row.topRoute,
    status: row.status as ErrorGroupStatus,
    reopenedAt: row.reopenedAt ? row.reopenedAt.toISOString() : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

export interface ListErrorGroupsFilter {
  readonly status?: ErrorGroupStatus | "all";
  readonly source?: ErrorSource | "all";
  readonly sinceVersion?: string;
}

export async function listErrorGroups(
  filter: ListErrorGroupsFilter = {},
  db: DbClient = getDb(),
): Promise<AdminErrorGroupsResponse> {
  const conditions = [];
  if (filter.status && filter.status !== "all") {
    conditions.push(eq(errorGroups.status, filter.status));
  }
  if (filter.source && filter.source !== "all") {
    conditions.push(eq(errorGroups.source, filter.source));
  }

  const rows = await db
    .select()
    .from(errorGroups)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(errorGroups.lastSeen), desc(errorGroups.id))
    .limit(200);

  const allVersionsRows = await db
    .select({
      first: errorGroups.firstAppVersion,
      last: errorGroups.lastAppVersion,
    })
    .from(errorGroups);

  const versionsSet = new Set<string>([APP_VERSION]);
  for (const r of allVersionsRows) {
    if (r.first) versionsSet.add(r.first);
    if (r.last) versionsSet.add(r.last);
  }
  const availableVersions = [...versionsSet].sort((a, b) => compareSemver(b, a));

  const since = filter.sinceVersion?.trim();
  const filteredRows =
    since && since !== "all"
      ? rows.filter((r) => compareSemver(r.firstAppVersion, since) >= 0)
      : rows;

  return {
    currentAppVersion: APP_VERSION,
    availableVersions,
    groups: filteredRows.map(toGroupSummary),
  };
}

export async function getErrorGroupDetail(
  groupId: string,
  db: DbClient = getDb(),
): Promise<AdminErrorGroupDetailResponse | null> {
  const [group] = await db.select().from(errorGroups).where(eq(errorGroups.id, groupId)).limit(1);
  if (!group) return null;

  const events = await db
    .select()
    .from(errorEvents)
    .where(eq(errorEvents.groupId, groupId))
    .orderBy(desc(errorEvents.occurredAt), desc(errorEvents.id))
    .limit(50);

  return {
    group: toGroupSummary(group),
    sampleStack: events[0]?.stack ?? "",
    events: events.map((ev) => ({
      id: ev.id,
      occurredAt: ev.occurredAt.toISOString(),
      route: ev.route,
      method: ev.method,
      statusCode: ev.statusCode,
      appVersion: ev.appVersion,
      role: ev.role as ErrorRole,
      browserFamily: ev.browserFamily,
      osFamily: ev.osFamily,
    })),
  };
}

export async function updateErrorGroupStatus(
  groupId: string,
  status: ErrorGroupStatus,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<ErrorGroupSummary | null> {
  const [updated] = await db
    .update(errorGroups)
    .set({
      status,
      resolvedAt: status === "resolved" ? now : null,
      ...(status === "resolved" ? {} : { reopenedAt: null }),
    })
    .where(eq(errorGroups.id, groupId))
    .returning();

  return updated ? toGroupSummary(updated) : null;
}

export async function countServerErrorsLastHour(
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<number> {
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(errorEvents)
    .innerJoin(errorGroups, eq(errorEvents.groupId, errorGroups.id))
    .where(and(eq(errorGroups.source, "server"), gte(errorEvents.occurredAt, hourAgo)));
  return Number(row?.count ?? 0);
}

export async function countPilotErrorBasics(
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<{ readonly errorsLast24Hours: number; readonly newErrorGroupsToday: number }> {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const d = todayInKolkata(now);
  const kolkataDateStr = `${String(d.year).padStart(4, "0")}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
  const kolkataToday = new Date(`${kolkataDateStr}T00:00:00+05:30`);

  const [evRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(errorEvents)
    .where(gte(errorEvents.occurredAt, dayAgo));

  const [grpRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(errorGroups)
    .where(gte(errorGroups.firstSeen, kolkataToday));

  return {
    errorsLast24Hours: Number(evRow?.count ?? 0),
    newErrorGroupsToday: Number(grpRow?.count ?? 0),
  };
}
