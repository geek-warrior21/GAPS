import type { AdminFeedbackFilter, CreateFeedbackRequest, FeedbackItemDto } from "@gaps/contracts";
import type { SQL } from "drizzle-orm";
import {
  and,
  desc,
  eq,
  getDb,
  gte,
  learnerFeedback,
  learningSessions,
  lte,
  type DbClient,
} from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "./auth/learner";
import { APP_VERSION } from "./env";

/**
 * Pilot launch kit: stores learner feedback (`note` is never sent to any AI model and never logged).
 */
export async function submitLearnerFeedback(
  studentId: string,
  input: CreateFeedbackRequest,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<{ id: string }> {
  let validSessionId: string | null = null;
  if (input.sessionId) {
    const [sessionRow] = await db
      .select({ id: learningSessions.id })
      .from(learningSessions)
      .where(
        and(eq(learningSessions.id, input.sessionId), eq(learningSessions.studentId, studentId)),
      )
      .limit(1);
    validSessionId = sessionRow?.id ?? null;
  }

  const id = `fbk_${makeUlid(now.getTime(), cryptoRng)}`;
  await db.insert(learnerFeedback).values({
    id,
    studentId,
    rating: input.rating,
    note: input.note ?? null,
    route: input.route,
    sessionId: validSessionId,
    appVersion: APP_VERSION,
    createdAt: now,
  });

  return { id };
}

export async function listAdminFeedback(
  filter: AdminFeedbackFilter = {},
  db: DbClient = getDb(),
): Promise<FeedbackItemDto[]> {
  const conditions: SQL[] = [];
  if (filter.rating !== undefined) {
    conditions.push(eq(learnerFeedback.rating, filter.rating));
  }
  if (filter.from) {
    conditions.push(gte(learnerFeedback.createdAt, new Date(`${filter.from}T00:00:00.000Z`)));
  }
  if (filter.to) {
    conditions.push(lte(learnerFeedback.createdAt, new Date(`${filter.to}T23:59:59.999Z`)));
  }

  const rows = await db
    .select({
      id: learnerFeedback.id,
      rating: learnerFeedback.rating,
      note: learnerFeedback.note,
      route: learnerFeedback.route,
      sessionId: learnerFeedback.sessionId,
      appVersion: learnerFeedback.appVersion,
      createdAt: learnerFeedback.createdAt,
    })
    .from(learnerFeedback)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(learnerFeedback.createdAt), desc(learnerFeedback.id))
    .limit(500);

  return rows.map((row) => ({
    id: row.id,
    rating: row.rating,
    note: row.note,
    route: row.route,
    sessionId: row.sessionId,
    appVersion: row.appVersion,
    createdAt: row.createdAt.toISOString(),
  }));
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatFeedbackCsv(items: readonly FeedbackItemDto[]): string {
  const header = ["id", "created_at", "rating", "route", "session_id", "app_version", "note"]
    .map(escapeCsvCell)
    .join(",");
  const rows = items.map((item) =>
    [
      item.id,
      item.createdAt,
      item.rating,
      item.route,
      item.sessionId ?? "",
      item.appVersion,
      item.note ?? "",
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `${[header, ...rows].join("\n")}\n`;
}
