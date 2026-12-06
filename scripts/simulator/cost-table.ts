import {
  callCostMicroInr,
  callMayReason,
  priceForPurpose,
  readMonthlyBudgetInr,
  readTopicCostEstimateInr,
  readUsdInr,
  roleForPurpose,
  roleOutputCap,
  roleReasoningAllowance,
  roleReasoningEffort,
  type LlmPurpose,
} from "../../packages/ai/src/index";

/**
 * Session 11: the worst-case cost table verify:intel prints. Pure: the eval records the largest
 * prompt and request per purpose (the real prompt builders run under the mock provider), and this
 * prices each call as ISOQUANT would bill it: the role's max_tokens (visible cap + reasoning
 * allowance) all used, at the published prices (or the LLM_PRICE_* settings) × USD_INR. "Cached"
 * bills the system prompt (the stable prefix) at the cached-input price.
 */

export interface PurposeSize {
  calls: number;
  maxSystemChars: number;
  maxInputChars: number;
  /** The largest max_tokens a caller asked for (before the role cap and allowance). */
  maxRequestedTokens: number;
}

export type SizeMap = Map<string, PurposeSize>;

export function observeSize(
  sizes: SizeMap,
  req: {
    readonly purpose: string;
    readonly system: string;
    readonly input: string;
    readonly maxOutputTokens: number;
  },
): void {
  const s = sizes.get(req.purpose) ?? {
    calls: 0,
    maxSystemChars: 0,
    maxInputChars: 0,
    maxRequestedTokens: 0,
  };
  s.calls += 1;
  s.maxSystemChars = Math.max(s.maxSystemChars, req.system.length);
  s.maxInputChars = Math.max(s.maxInputChars, req.input.length);
  s.maxRequestedTokens = Math.max(s.maxRequestedTokens, req.maxOutputTokens);
  sizes.set(req.purpose, s);
}

export interface CostRow {
  readonly purpose: string;
  readonly role: "writer" | "checker";
  readonly calls: number;
  readonly inputTokens: number;
  /** Input tokens of the system prompt (the prefix the provider can cache). */
  readonly prefixTokens: number;
  readonly maxTokens: number;
  readonly worstInr: number;
  readonly worstCachedInr: number;
}

export interface CostTotals {
  readonly worstInr: number;
  readonly worstCachedInr: number;
}

export interface CostTable {
  readonly usdInr: number;
  readonly rows: readonly CostRow[];
  /** One plan call plus its one repair (the most a planned session can call). */
  readonly perSession: CostTotals | null;
  /** Calls per generated topic, measured in this run (topic_gate counted once per topic). */
  readonly topicCalls: Readonly<Record<string, number>> | null;
  /** The measured mix, and the same with every pack authored twice (the regenerate limit). */
  readonly perTopic: CostTotals | null;
  readonly perTopicRegenerated: CostTotals | null;
  /** Purposes in the topic mix this run never called (they add nothing to the totals). */
  readonly unmeasuredTopicPurposes: readonly string[];
  readonly budgetInr: number;
  readonly sessionsCovered: { readonly worst: number; readonly cached: number } | null;
  readonly topicsCovered: { readonly worst: number; readonly cached: number } | null;
  readonly topicEstimateInr: number;
  /** A suggested EXPLORE_TOPIC_COST_ESTIMATE_INR (not applied). */
  readonly suggestedTopicEstimateInr: number | null;
}

/** The env the table prices with: ISOQUANT with the pair (no request is made with it). */
export function pricingEnv(
  base: Record<string, string | undefined>,
): Record<string, string | undefined> {
  return {
    ...base,
    LLM_PROVIDER: "isoquant",
    ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
    ISOQUANT_API_KEY: "cost-table-placeholder-not-a-key",
    LLM_MODEL_WRITER: base.LLM_MODEL_WRITER || "deepseek-v4.1-flash-1017-fast",
    LLM_MODEL_CHECKER: base.LLM_MODEL_CHECKER || "glm-5.3-flash",
  };
}

/** The max_tokens ISOQUANT is sent for a purpose (as applyRoleSettings computes it). */
export function sentMaxTokens(
  purpose: LlmPurpose,
  requested: number,
  env: Record<string, string | undefined>,
): number {
  const cap = roleOutputCap(purpose, env);
  const visible = cap !== undefined ? Math.min(requested, cap) : requested;
  return callMayReason(roleReasoningEffort(purpose, env), env)
    ? visible + roleReasoningAllowance(purpose, env)
    : visible;
}

const TOPIC_PIPELINE = ["topic_map", "author", "solve_check", "critic"] as const;
const PACK_CALLS = new Set(["author", "solve_check", "critic"]);

/** Calls per purpose made while authoring `topics` generated topics (from the eval). */
export interface TopicAuthoring {
  readonly topics: number;
  readonly calls: Readonly<Record<string, number>>;
}

export function buildCostTable(
  sizes: SizeMap,
  baseEnv: Record<string, string | undefined>,
  authoring: TopicAuthoring | null = null,
): CostTable {
  const env = pricingEnv(baseEnv);
  const rows: CostRow[] = [];
  for (const [purpose, s] of [...sizes.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const p = purpose as LlmPurpose;
    const inputTokens = Math.ceil((s.maxSystemChars + s.maxInputChars) / 3) + 32;
    const prefixTokens = Math.ceil(s.maxSystemChars / 3);
    const maxTokens = sentMaxTokens(p, s.maxRequestedTokens, env);
    const price = priceForPurpose(p, env);
    rows.push({
      purpose,
      role: roleForPurpose(p),
      calls: s.calls,
      inputTokens,
      prefixTokens,
      maxTokens,
      worstInr: callCostMicroInr(inputTokens, maxTokens, price) / 1_000_000,
      worstCachedInr: callCostMicroInr(inputTokens, maxTokens, price, prefixTokens) / 1_000_000,
    });
  }
  const byPurpose = new Map(rows.map((r) => [r.purpose, r]));
  const sum = (parts: ReadonlyArray<readonly [string, number]>): CostTotals => ({
    worstInr: parts.reduce((a, [p, n]) => a + n * (byPurpose.get(p)?.worstInr ?? 0), 0),
    worstCachedInr: parts.reduce((a, [p, n]) => a + n * (byPurpose.get(p)?.worstCachedInr ?? 0), 0),
  });

  const perSession = byPurpose.has("plan")
    ? sum([
        ["plan", 1],
        ["plan_repair", byPurpose.has("plan_repair") ? 1 : 0],
      ])
    : null;
  // plan_repair unobserved: price it like plan (same caps and prompt family).
  const session =
    perSession && !byPurpose.has("plan_repair")
      ? { worstInr: perSession.worstInr * 2, worstCachedInr: perSession.worstCachedInr * 2 }
      : perSession;

  // Only calls made while authoring count toward a topic (earned-trust re-solves and Solve With
  // Me also use solve_check).
  const topics = authoring?.topics ?? 0;
  let topicCalls: Record<string, number> | null = null;
  let perTopic: CostTotals | null = null;
  let perTopicRegenerated: CostTotals | null = null;
  if (authoring && topics > 0) {
    topicCalls = { topic_gate: 1 };
    for (const p of TOPIC_PIPELINE) topicCalls[p] = (authoring.calls[p] ?? 0) / topics;
    const mix = Object.entries(topicCalls);
    perTopic = sum(mix);
    // The pack pipeline authors at most twice: the measured mix with every pack call doubled.
    perTopicRegenerated = sum(mix.map(([p, n]) => [p, PACK_CALLS.has(p) ? 2 * n : n]));
  }

  const budgetInr = readMonthlyBudgetInr(baseEnv);
  const covered = (t: CostTotals | null) =>
    t && t.worstInr > 0
      ? {
          worst: Math.floor(budgetInr / t.worstInr),
          cached: Math.floor(budgetInr / t.worstCachedInr),
        }
      : null;
  return {
    usdInr: readUsdInr(env),
    rows,
    perSession: session,
    topicCalls,
    perTopic,
    perTopicRegenerated,
    unmeasuredTopicPurposes: topicCalls
      ? Object.keys(topicCalls).filter((p) => !byPurpose.has(p))
      : [],
    budgetInr,
    sessionsCovered: covered(session),
    topicsCovered: covered(perTopicRegenerated),
    topicEstimateInr: readTopicCostEstimateInr(baseEnv),
    // The regenerate-limit worst case, no cache, rounded up to the next ₹0.50.
    suggestedTopicEstimateInr: perTopicRegenerated
      ? Math.max(0.5, Math.ceil(perTopicRegenerated.worstInr * 2) / 2)
      : null,
  };
}

const inr = (n: number) => `₹${n.toFixed(4)}`;

/** The lines verify:intel prints (and the report's section). */
export function formatCostTable(t: CostTable): string[] {
  const lines = [
    `Worst-case cost per call (max_tokens all used; published prices × USD_INR ${t.usdInr}):`,
    "  purpose             role     calls  in tok  prefix  max_tokens  worst      cached prefix",
  ];
  for (const r of t.rows) {
    lines.push(
      `  ${r.purpose.padEnd(19)} ${r.role.padEnd(8)} ${String(r.calls).padStart(5)}  ${String(
        r.inputTokens,
      ).padStart(6)}  ${String(r.prefixTokens).padStart(6)}  ${String(r.maxTokens).padStart(
        10,
      )}  ${inr(r.worstInr).padEnd(9)}  ${inr(r.worstCachedInr)}`,
    );
  }
  lines.push(
    t.perSession
      ? `Per planned session (plan + one repair): ${inr(t.perSession.worstInr)} worst, ${inr(
          t.perSession.worstCachedInr,
        )} with the cached prefix`
      : "Per planned session: not measured (no plan call in this run)",
  );
  if (t.perTopic && t.perTopicRegenerated && t.topicCalls) {
    const mix = Object.entries(t.topicCalls)
      .map(([p, n]) => `${p} ×${Number(n.toFixed(1))}`)
      .join(", ");
    lines.push(
      `Per generated topic (${mix}): ${inr(t.perTopic.worstInr)} worst, ${inr(
        t.perTopic.worstCachedInr,
      )} cached; every pack regenerated: ${inr(t.perTopicRegenerated.worstInr)} worst, ${inr(
        t.perTopicRegenerated.worstCachedInr,
      )} cached${
        t.unmeasuredTopicPurposes.length > 0
          ? `; not measured in this run: ${t.unmeasuredTopicPurposes.join(", ")}`
          : ""
      }`,
    );
  } else {
    lines.push("Per generated topic: not measured (no topic authored in this run)");
  }
  lines.push(
    `₹${t.budgetInr.toLocaleString("en-IN")} covers: ${
      t.sessionsCovered
        ? `${t.sessionsCovered.worst.toLocaleString("en-IN")} sessions worst (${t.sessionsCovered.cached.toLocaleString("en-IN")} cached)`
        : "sessions not measured"
    }; ${
      t.topicsCovered
        ? `${t.topicsCovered.worst.toLocaleString("en-IN")} topics worst, packs regenerated (${t.topicsCovered.cached.toLocaleString("en-IN")} cached)`
        : "topics not measured"
    }`,
  );
  lines.push(
    t.suggestedTopicEstimateInr !== null
      ? `EXPLORE_TOPIC_COST_ESTIMATE_INR: now ₹${t.topicEstimateInr}; suggested ₹${t.suggestedTopicEstimateInr.toFixed(2)} (the regenerated worst case, rounded up; not applied)`
      : `EXPLORE_TOPIC_COST_ESTIMATE_INR: now ₹${t.topicEstimateInr}; no suggestion without a measured topic`,
  );
  return lines;
}
