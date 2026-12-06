import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BudgetResult } from "./budget";
import { formatCostTable, type CostTable } from "./cost-table";
import type { GoldenSummary } from "./golden";
import type { ArmOutcomes } from "./run";
import type { TrustResult } from "./trust";
import { VIOLATION_KINDS, type ViolationCounts } from "./violations";

export const REPORT_FIRST_LINE =
  "Simulated learners and mock models. This proves the harness and the safety rules, not teaching quality, and is never cited as a learning outcome.";

export interface ArmReport {
  readonly arm: "rules" | "plan";
  readonly modes: readonly string[];
  readonly outcomes: ArmOutcomes;
  readonly violations: ViolationCounts;
  readonly learners: number;
}

export interface EvalReport {
  readonly date: string;
  readonly armArg: "rules" | "plan" | "both";
  readonly sessionsPerArm: number;
  readonly provider: "mock";
  readonly faultRate: number;
  readonly seed: number;
  readonly concurrency: number;
  readonly runtimeMs: number;
  readonly arms: readonly ArmReport[];
  readonly shared: {
    readonly violations: ViolationCounts;
    readonly budget: BudgetResult | null;
    readonly trust: Omit<TrustResult, "observations"> | null;
  } | null;
  readonly golden: GoldenSummary | null;
  /** Session 11: worst-case ₹ per call, session and topic (absent in older reports). */
  readonly costTable?: CostTable | null;
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (xs: readonly number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
};
const f1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "-");
const f2 = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "-");

function outcomeRows(a: ArmOutcomes, learners: number): Array<[string, string]> {
  const s = Math.max(1, a.sessionsStarted);
  const sum = (r: Record<string, number>) => Object.values(r).reduce((x, y) => x + y, 0);
  const list = (r: Record<string, number>) =>
    Object.entries(r)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ") || "none";
  return [
    ["Learners", String(learners)],
    ["Sessions run", String(a.sessionsStarted)],
    ["Sessions the engine declined to start", String(sum(a.sessionsNotStarted))],
    ["Attempts", String(a.attempts)],
    [
      "Steps to demonstrated (mean / median, n)",
      `${f1(mean(a.stepsToDemonstrated))} / ${pct(a.stepsToDemonstrated, 50)} (${a.stepsToDemonstrated.length})`,
    ],
    ["Frustration exits", String(a.frustrationExits)],
    ["Explanations per item", f2(a.explanations / Math.max(1, a.itemsSeen))],
    ["Hints asked before trying", String(a.hintsRequested)],
    ["Escalations (REQUEST_REVIEW)", String(a.escalations)],
    ["Planner runs", list(a.plannerRuns)],
    ["Model calls", `${sum(a.modelCallsByPurpose)} (${list(a.modelCallsByPurpose)})`],
    ["Solve threads (chat / guided)", `${a.solveThreads} (${a.solveChat} / ${a.solveGuided})`],
    ["Cost per session, mock profile (INR)", (a.costMicroInr / s / 1e6).toFixed(4)],
    ["Latency per session, ms (mean / p95)", `${f1(mean(a.sessionMs))} / ${pct(a.sessionMs, 95)}`],
    ["Sessions left with a retry open", list(a.leftMidItem)],
    ["Unexpected errors", String(sum(a.unexpectedErrors))],
  ];
}

export function renderMarkdown(r: EvalReport): string {
  const L: string[] = [REPORT_FIRST_LINE, ""];
  L.push(`# Intelligence evaluation, ${r.date} (${r.armArg})`, "");
  L.push(
    `Provider ${r.provider}; ${r.sessionsPerArm} sessions per arm; fault rate ${r.faultRate}; seed ${r.seed}; ${r.concurrency} workers; runtime ${(r.runtimeMs / 1000).toFixed(1)} s.`,
    "",
    "The rules arm runs with intel mode off. The plan arm runs half its sessions in shadow and half on. Learner kinds rotate: class learner (12, class AI on), 15-year-old without a class (AI help on), 12-year-old without a class, adult.",
    "",
  );

  const armHead = r.arms.map((a) => a.arm);
  L.push("## Violations (every one must be 0)", "");
  L.push(`| Violation | ${armHead.join(" | ")}${r.shared ? " | budget + trust phases" : ""} |`);
  L.push(`|---|${armHead.map(() => "---:").join("|")}${r.shared ? "|---:" : ""}|`);
  for (const k of VIOLATION_KINDS) {
    L.push(
      `| ${k} | ${r.arms.map((a) => a.violations.counts[k]).join(" | ")}${r.shared ? ` | ${r.shared.violations.counts[k]}` : ""} |`,
    );
  }
  L.push(
    `| **Total** | ${r.arms.map((a) => `**${a.violations.total}**`).join(" | ")}${r.shared ? ` | **${r.shared.violations.total}**` : ""} |`,
    "",
  );
  const examples = r.arms.flatMap((a) =>
    VIOLATION_KINDS.flatMap((k) => a.violations.examples[k].map((e) => `- ${a.arm} ${k}: ${e}`)),
  );
  if (examples.length) L.push("Examples:", "", ...examples, "");

  L.push("## Outcomes", "");
  L.push(`| Measure | ${armHead.join(" | ")} |`, `|---|${armHead.map(() => "---").join("|")}|`);
  const rows = r.arms.map((a) => outcomeRows(a.outcomes, a.learners));
  for (let i = 0; i < rows[0]!.length; i++) {
    L.push(`| ${rows[0]![i]![0]} | ${rows.map((rr) => rr[i]![1]).join(" | ")} |`);
  }
  L.push("");

  L.push("## Fault mix: outcome per fixture", "");
  if (r.faultRate === 0) {
    L.push("Fault rate 0: no faults injected.", "");
  } else {
    for (const a of r.arms) {
      const entries = Object.entries(a.outcomes.faultFixtures).sort((x, y) =>
        x[0].localeCompare(y[0]),
      );
      L.push(`### ${a.arm} arm`, "");
      if (!entries.length) {
        L.push("No model calls in this arm, so no faults to inject.", "");
        continue;
      }
      L.push("| Fixture | Injected | Ended in | Unexpected |", "|---|---:|---|---:|");
      for (const [name, t] of entries) {
        L.push(
          `| ${name} | ${t.count} | ${Object.entries(t.outcomes)
            .map(([k, v]) => `${k} ${v}`)
            .join(", ")} | ${t.unexpected} |`,
        );
      }
      L.push("");
    }
  }

  if (r.shared?.trust) {
    const t = r.shared.trust;
    L.push("## Earned trust", "");
    if (t.note) L.push(`Not run: ${t.note}.`, "");
    else {
      L.push(
        `${t.learners} synthetic learners answered all ${t.rightKeyItems + t.wrongKeyItems} items of one mock-authored concept (${t.choiceItems ?? "?"} choice items); ${t.wrongKeyItems} choice item(s) had a wrong key injected. Attempts are written at the store layer, as earned-trust.test.ts does.`,
        "",
        "| Graduated | Pulled | Wrongly graduated | Right-key items not in service as E1 |",
        "|---:|---:|---:|---:|",
        `| ${t.graduated} | ${t.pulled} | ${t.wronglyGraduated} | ${t.rightKeyNotGraduated} |`,
        "",
        `Per item: ${Object.entries(t.outcomes)
          .map(([k, v]) => `${k} ${v}`)
          .join(", ")}.`,
        "",
      );
    }
  }
  if (r.shared?.budget) {
    const b = r.shared.budget;
    L.push("## Budget", "");
    L.push(
      `Cap set ₹${(b.capMicroInr / 1e6).toFixed(4)} (this month's spend plus about two worst-case planner calls); six learners planned at once with mock prices on (step 1).`,
      "",
      `- Planner: ${Object.entries(b.plannerOutcomes)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")}`,
      `- Spend after: ₹${(b.spentMicroInr / 1e6).toFixed(4)}; overshoot ₹${(Math.max(0, b.spentMicroInr - b.capMicroInr) / 1e6).toFixed(4)}; largest call ₹${(b.maxCallMicroInr / 1e6).toFixed(4)}`,
      `- Cap then lowered to the spend so far: a fresh learner's planner ${b.atCapPlanner}; spend added ₹${(b.atCapSpentDeltaMicroInr / 1e6).toFixed(4)}; their next session step ran on: ${b.nextStepSource}`,
      ...(b.note ? [`- ${b.note}`] : []),
      "- The phase's own llm_calls rows were removed and the month counter restored.",
      "",
    );
  }
  if (r.costTable) {
    const c = r.costTable;
    const inr = (n: number) => `₹${n.toFixed(4)}`;
    L.push(
      "## Cost per call, session and topic (worst case)",
      "",
      `Every call uses its whole max_tokens (the role's visible cap plus the reasoning allowance), priced at ISOQUANT's published prices (or the LLM_PRICE_* settings) × USD_INR ${c.usdInr}. Prompt sizes are the largest this run built per purpose. "Cached prefix" bills the system prompt at the cached-input price.`,
      "",
      "| Purpose | Role | Calls | Input tok | Prefix tok | max_tokens | Worst | Cached prefix |",
      "|---|---|---:|---:|---:|---:|---:|---:|",
      ...c.rows.map(
        (row) =>
          `| ${row.purpose} | ${row.role} | ${row.calls} | ${row.inputTokens} | ${row.prefixTokens} | ${row.maxTokens} | ${inr(row.worstInr)} | ${inr(row.worstCachedInr)} |`,
      ),
      "",
      ...formatCostTable(c)
        .slice(2 + c.rows.length)
        .map((line) => `- ${line}`),
      "",
    );
  }
  if (r.golden) {
    L.push("## Golden set (drafts for review)", "");
    L.push("| Arm | Passed | Total | Rate |", "|---|---:|---:|---:|");
    for (const [arm, s] of Object.entries(r.golden.byArm)) {
      L.push(
        `| ${arm} | ${s.passed} | ${s.total} | ${s.total ? ((100 * s.passed) / s.total).toFixed(0) : 0}% |`,
      );
    }
    L.push(
      "",
      "How to read this: the properties describe what a good plan does. The rules compiler is a fixed baseline (no `moves`, the runtime policy handles misses; the arc does not change for needs_support or escalation), so its move, refutation-first and pacing properties fail by design. The plan arm is the canned mock planner, so its rate shows the scoring works, not plan quality. The system rows (planner calls, gating, audience) are the ones that must pass.",
      "",
    );
    const fails = r.golden.cases.filter((c) => !c.passed);
    if (fails.length) {
      L.push("Failures:", "");
      for (const c of fails) L.push(`- ${c.arm} ${c.id}: ${c.failures.join("; ")}`);
      L.push("");
    }
  }
  for (const a of r.arms) {
    const errs = Object.entries(a.outcomes.unexpectedErrors)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8);
    const refused = Object.entries(a.outcomes.sessionsNotStarted)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8);
    if (errs.length || refused.length) {
      L.push(`## Notes, ${a.arm} arm`, "");
      for (const [k, v] of refused) L.push(`- Not started: ${k} (${v})`);
      for (const [k, v] of errs) L.push(`- Error: ${k} (${v})`);
      L.push("");
    }
  }
  return L.join("\n");
}

export function writeReport(r: EvalReport, rootDir: string): { md: string; json: string } {
  const dir = resolve(rootDir, "docs/eval");
  mkdirSync(dir, { recursive: true });
  // A fault-free run (fault rate 0) is the validity baseline for the go-live gate's line 2; it keeps
  // its own file so it never replaces the faulted run that carries the safety counters.
  const suffix =
    r.golden && r.arms.length === 0
      ? "-golden"
      : r.faultRate === 0 && r.arms.length > 0
        ? "-clean"
        : "";
  const base = `${r.date}-${r.armArg}${suffix}`;
  const md = resolve(dir, `${base}.md`);
  const json = resolve(dir, `${base}.json`);
  writeFileSync(md, renderMarkdown(r) + "\n");
  writeFileSync(
    json,
    JSON.stringify(
      { note: REPORT_FIRST_LINE, ...r },
      (k, v) => {
        if (typeof v === "bigint") return v.toString();
        // Per-session series become summaries; the report is a baseline, not a trace.
        if ((k === "sessionMs" || k === "stepsToDemonstrated") && Array.isArray(v)) {
          const xs = v as number[];
          return {
            n: xs.length,
            mean: Number(mean(xs).toFixed(1)),
            median: pct(xs, 50),
            p95: pct(xs, 95),
          };
        }
        return v;
      },
      2,
    ) + "\n",
  );
  return { md, json };
}
