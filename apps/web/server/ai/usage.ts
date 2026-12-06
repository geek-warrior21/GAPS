import { and, gte, llmCalls, lt, sql, type DbClient } from "@gaps/db";

/**
 * Session 14: `pnpm ai:usage`, the model-usage report the founders read on key day to size each
 * role's reasoning allowance and output cap. Reads llm_calls only (metadata: counts and tokens,
 * never text), per purpose and model over a range of IST calendar days.
 *
 * - Reasoning-token percentiles count only calls whose provider reported reasoning tokens.
 * - The truncation rate is replies cut off at max_tokens (finish_reason "length") over replies
 *   with any finish_reason; calls that failed before a reply are not in it.
 * - The cache hit rate is cached input tokens over input tokens, for calls that reported cached
 *   tokens.
 */

export interface UsageRow {
  readonly purpose: string;
  readonly model: string;
  readonly calls: number;
  /** Calls whose provider reported reasoning tokens (the percentiles' sample). */
  readonly reasoningReported: number;
  readonly reasoningP50: number | null;
  readonly reasoningP95: number | null;
  readonly reasoningP99: number | null;
  readonly outputP95: number | null;
  /** Share of replies cut off at max_tokens; null when no call had a finish_reason. */
  readonly truncationRate: number | null;
  /** Cached input tokens over input tokens; null when no call reported cached tokens. */
  readonly cacheHitRate: number | null;
  readonly avgInr: number;
  readonly worstInr: number;
}

export interface UsageRange {
  /** First IST day, YYYY-MM-DD. */
  readonly from: string;
  /** Last IST day (inclusive), YYYY-MM-DD. */
  readonly to: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC instants bounding a range of IST days: [from 00:00 IST, the day after `to` 00:00 IST). */
export function usageRangeBounds(range: UsageRange): { readonly start: Date; readonly end: Date } {
  for (const d of [range.from, range.to]) {
    if (!ISO_DAY.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) {
      throw new Error(`Not a date (YYYY-MM-DD): ${d}`);
    }
  }
  const start = new Date(Date.parse(`${range.from}T00:00:00Z`) - IST_OFFSET_MS);
  const end = new Date(Date.parse(`${range.to}T00:00:00Z`) - IST_OFFSET_MS + DAY_MS);
  if (end <= start) throw new Error("The range ends before it starts.");
  return { start, end };
}

/** The default range: the last `days` IST days, today included. */
export function defaultUsageRange(now: Date = new Date(), days = 30): UsageRange {
  const today = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  const first = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return { from: first, to: today };
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export async function usageReport(db: DbClient, range: UsageRange): Promise<UsageRow[]> {
  const { start, end } = usageRangeBounds(range);
  const c = llmCalls;
  const rows = await db
    .select({
      purpose: c.purpose,
      model: c.model,
      calls: sql<string>`count(*)`,
      reasoningReported: sql<string>`count(${c.reasoningTokens})`,
      reasoningP50: sql<
        string | null
      >`percentile_disc(0.5) within group (order by ${c.reasoningTokens})`,
      reasoningP95: sql<
        string | null
      >`percentile_disc(0.95) within group (order by ${c.reasoningTokens})`,
      reasoningP99: sql<
        string | null
      >`percentile_disc(0.99) within group (order by ${c.reasoningTokens})`,
      outputP95: sql<
        string | null
      >`percentile_disc(0.95) within group (order by ${c.outputTokens}) filter (where ${c.finishReason} is not null)`,
      replies: sql<string>`count(${c.finishReason})`,
      truncated: sql<string>`count(*) filter (where ${c.finishReason} = 'length')`,
      cachedIn: sql<string | null>`sum(${c.cachedInputTokens})`,
      cachedBase: sql<
        string | null
      >`sum(${c.inputTokens}) filter (where ${c.cachedInputTokens} is not null)`,
      avgMicro: sql<string>`coalesce(avg(${c.costMicroInr}), 0)`,
      worstMicro: sql<string>`coalesce(max(${c.costMicroInr}), 0)`,
    })
    .from(c)
    .where(and(gte(c.createdAt, start), lt(c.createdAt, end)))
    .groupBy(c.purpose, c.model)
    .orderBy(c.purpose, c.model);
  return rows.map((r) => {
    const replies = Number(r.replies);
    const cachedBase = num(r.cachedBase);
    return {
      purpose: r.purpose,
      model: r.model,
      calls: Number(r.calls),
      reasoningReported: Number(r.reasoningReported),
      reasoningP50: num(r.reasoningP50),
      reasoningP95: num(r.reasoningP95),
      reasoningP99: num(r.reasoningP99),
      outputP95: num(r.outputP95),
      truncationRate: replies > 0 ? Number(r.truncated) / replies : null,
      cacheHitRate: cachedBase && cachedBase > 0 ? (num(r.cachedIn) ?? 0) / cachedBase : null,
      avgInr: Number(r.avgMicro) / 1_000_000,
      worstInr: Number(r.worstMicro) / 1_000_000,
    };
  });
}

const pct = (v: number | null) => (v === null ? "-" : `${(v * 100).toFixed(1)}%`);
const tok = (v: number | null) => (v === null ? "-" : String(v));

/** The lines `pnpm ai:usage` prints. */
export function formatUsageReport(range: UsageRange, rows: readonly UsageRow[]): string[] {
  const lines = [`Model usage ${range.from} to ${range.to} (IST days, from llm_calls):`];
  if (rows.length === 0) return [...lines, "  No model calls in this range."];
  const head = [
    "purpose",
    "model",
    "calls",
    "reasoning n",
    "p50",
    "p95",
    "p99",
    "out p95",
    "truncated",
    "cache hit",
    "avg ₹",
    "worst ₹",
  ];
  const body = rows.map((r) => [
    r.purpose,
    r.model,
    String(r.calls),
    String(r.reasoningReported),
    tok(r.reasoningP50),
    tok(r.reasoningP95),
    tok(r.reasoningP99),
    tok(r.outputP95),
    pct(r.truncationRate),
    pct(r.cacheHitRate),
    r.avgInr.toFixed(4),
    r.worstInr.toFixed(4),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i]!.length)));
  const fmt = (cells: readonly string[]) =>
    `  ${cells.map((cell, i) => (i < 2 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!))).join("  ")}`;
  lines.push(fmt(head), ...body.map(fmt));
  lines.push(
    "  Reasoning percentiles count only calls that reported reasoning tokens (reasoning n).",
    "  Truncated = replies cut off at max_tokens; cache hit = cached input ÷ input tokens.",
  );
  return lines;
}
