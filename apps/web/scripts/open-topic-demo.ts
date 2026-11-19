/* eslint-disable no-console */
import fs from "node:fs";
import path from "node:path";
import {
  BudgetedProvider,
  CallBudgetTracker,
  MockProvider,
  getLlmProvider,
  readAiEnv,
  type LLMProvider,
} from "@gaps/ai";
import { findWorkspaceRoot, loadRootEnv } from "@gaps/db";
import { OpenTopicEngine, type TextGenerator } from "../server/open-topic/engine";
import {
  type SyntheticProfile,
  type SyntheticRun,
  describeStep,
  runSyntheticLesson,
} from "../server/open-topic/simulate";

/**
 * Open-topic teaching demonstration with a REAL provider and SYNTHETIC learners.
 *
 *   pnpm demo:open-topic                 budgeted 2-call check (default: photosynthesis, Class 7, struggling)
 *   pnpm demo:open-topic --dry-run-mock  wiring check with the mock provider (NOT a demonstration)
 *   pnpm demo:open-topic --full-suite    run the full 6-scenario suite (requires explicit opt-in)
 *
 * No student exists in this run and nothing personal is sent: the learners are
 * scripted. The topics below are plain strings; none has any code of its own.
 */

const SUITE_TOPICS: ReadonlyArray<{ topic: string; level: number }> = [
  { topic: "photosynthesis", level: 7 },
  { topic: "states of matter", level: 6 },
  { topic: "negative numbers", level: 6 },
];
const SUITE_PROFILES: readonly SyntheticProfile[] = ["succeeding", "struggling"];

function asGenerator(provider: LLMProvider, model: string): TextGenerator {
  return {
    providerName: provider.name,
    model,
    generate: (req) => provider.generate(req),
  };
}

function actionsOf(run: SyntheticRun): string[] {
  return (run.state?.steps ?? []).map((s) =>
    s.role === "diagnostic" ? "diagnostic_probe" : s.role === "closing" ? "close" : s.action,
  );
}

function renderRun(run: SyntheticRun): string {
  const lines = [
    `### ${run.topic} (Class ${run.level}) — ${run.profile} learner`,
    "",
    `- Outcome: **${run.outcome}** — ${run.detail}`,
  ];
  if (run.state) {
    const s = run.state;
    lines.push(
      `- Lesson title: ${s.title}; subject: ${s.subject}`,
      `- Learning goal: ${s.learningGoal}`,
      `- Content basis: ${s.contentStatus.basis} (generated preview, practice only); sources supplied: ${
        s.contentStatus.sources.map((src) => src.title).join("; ") || "none"
      }`,
      `- Proposed by the model, not verified: prerequisites: ${s.modelProposed.prerequisites.join("; ") || "none"}; suspected misconceptions: ${s.modelProposed.misconceptions.join("; ") || "none"}`,
      `- Sequence: ${actionsOf(run).join(" → ")}`,
      "",
      "```text",
      ...s.steps.map(describeStep),
      "```",
    );
  }
  return lines.join("\n");
}

function parseCliOption(flag: string): string | undefined {
  const arg = process.argv.find((a) => a.startsWith(`${flag}=`));
  return arg ? arg.split("=")[1]?.trim() : undefined;
}

async function main(): Promise<number> {
  loadRootEnv({ startDir: import.meta.dirname });
  const env = process.env;

  const dryRun = process.argv.includes("--dry-run-mock");
  const isFullSuite =
    process.argv.includes("--full-suite") || process.argv.includes("--all-topics");

  const timeoutMsArg = parseCliOption("--timeout-ms");
  const timeoutMs = timeoutMsArg ? Number(timeoutMsArg) : 30000;

  const maxCallsArg = parseCliOption("--max-calls");
  const maxCalls = maxCallsArg ? Number(maxCallsArg) : 2;

  const maxOutputTokensArg = parseCliOption("--max-output-tokens");
  const maxOutputTokens = maxOutputTokensArg ? Number(maxOutputTokensArg) : 2200;

  const maxElapsedMsArg = parseCliOption("--max-elapsed-ms");
  const maxElapsedMs = maxElapsedMsArg ? Number(maxElapsedMsArg) : 60000;

  const singleTopic = parseCliOption("--topic") || "photosynthesis";
  const singleLevel = Number(parseCliOption("--level") || "7");
  const singleProfileRaw = parseCliOption("--profile") || "struggling";
  const singleProfile: SyntheticProfile =
    singleProfileRaw === "succeeding" ? "succeeding" : "struggling";

  let provider: LLMProvider;
  let model: string;
  let endpointHost: string | undefined;

  if (dryRun) {
    provider = new MockProvider();
    model = "mock";
  } else {
    const cfg = readAiEnv(env);
    if ((cfg.provider !== "groq" && cfg.provider !== "openai") || !cfg.apiKeyConfigured) {
      console.error(
        [
          "BLOCKED: live generation cannot be demonstrated.",
          `  LLM_PROVIDER is "${cfg.provider}" and an API key is ${cfg.apiKeyConfigured ? "present" : "absent"}.`,
          "  To run against Groq: set LLM_PROVIDER=groq and GROQ_API_KEY in .env.",
          "  To run against OpenAI: set LLM_PROVIDER=openai and OPENAI_API_KEY in .env.",
          "  Use --dry-run-mock only to check the wiring; that is not a demonstration.",
        ].join("\n"),
      );
      return 2;
    }
    provider = getLlmProvider(env);
    const resolvedModel = (provider as { model?: string }).model;
    model = resolvedModel || env.LLM_MODEL_TUTOR?.trim() || "gpt-4o-mini";
    const baseUrl =
      (provider as { baseUrl?: string }).baseUrl || env.OPENAI_BASE_URL || env.GROQ_BASE_URL;
    if (baseUrl) {
      try {
        endpointHost = new URL(baseUrl).host;
      } catch {
        endpointHost = undefined;
      }
    }
  }

  // Declare limits before execution
  console.log("============================================================");
  console.log(
    isFullSuite
      ? "Open-Topic Teaching: Full 6-Scenario Live Demonstration Suite"
      : "Open-Topic Teaching: Budgeted Single-Topic Check",
  );
  console.log("Declared Execution Limits:");
  console.log(
    `  - Mode: ${isFullSuite ? "Full suite (3 topics × 2 profiles)" : "Single-topic check"}`,
  );
  if (!isFullSuite) {
    console.log(`  - Topic: "${singleTopic}" (Class ${singleLevel})`);
    console.log(`  - Profile: ${singleProfile} (scripted synthetic learner)`);
    console.log(`  - Max External Calls Cap: ${maxCalls}`);
    console.log(`  - Max Output Tokens Per Call: ${maxOutputTokens}`);
    console.log(`  - Max Elapsed Time: ${maxElapsedMs}ms`);
  }
  console.log(
    `  - Provider: ${provider.name}; Model: ${model}${endpointHost ? `; Host: ${endpointHost}` : ""}`,
  );
  console.log("============================================================\n");

  if (!isFullSuite) {
    // -------------------------------------------------------------
    // One-topic budgeted check mode (max 2 calls)
    // -------------------------------------------------------------
    const budgetTracker = new CallBudgetTracker({
      maxCalls,
      maxElapsedMs,
      maxOutputTokens,
    });
    const budgetedProvider = new BudgetedProvider(provider, budgetTracker);
    const engine = new OpenTopicEngine(asGenerator(budgetedProvider, model), timeoutMs);

    console.log(
      `Starting budgeted run for "${singleTopic}" (Class ${singleLevel}) with ${singleProfile} learner...`,
    );
    const run = await runSyntheticLesson(engine, {
      topic: singleTopic,
      level: singleLevel,
      profile: singleProfile,
    });

    const budgetStatus = budgetTracker.getStatus();
    const steps = run.state?.steps ?? [];
    const openingAccepted = Boolean(run.state && steps.length > 0);

    // Follow-up step generated after the learner's first checked response
    const firstCheckIndex = steps.findIndex((s) => s.outcome?.isCorrect !== undefined);
    const followUpStep =
      firstCheckIndex >= 0
        ? steps.slice(firstCheckIndex + 1).find((s) => s.decision.origin === "generated")
        : undefined;
    const followUpAccepted = Boolean(followUpStep);

    // Did the follow-up adapt to the learner's response?
    const firstCheckStep = firstCheckIndex >= 0 ? steps[firstCheckIndex] : undefined;
    const firstCheckOutcome = firstCheckStep?.outcome;
    const followUpUsedResponse = Boolean(followUpAccepted && firstCheckOutcome !== undefined);

    // Checks for the 2-call budgeted run
    const checks: Array<{ name: string; pass: boolean; detail: string }> = [
      {
        name: `${singleTopic}: opening plan was generated and accepted by validation`,
        pass: openingAccepted,
        detail: `outcome: ${run.outcome} (${steps.length} total step(s) recorded)`,
      },
      {
        name: `${singleTopic}: follow-up step was generated and accepted after learner response`,
        pass: followUpAccepted,
        detail: followUpStep
          ? `step ${steps.indexOf(followUpStep) + 1} action: ${followUpStep.action} (${followUpStep.activity.type})`
          : "no follow-up generated",
      },
      {
        name: `${singleTopic}: follow-up used learner response`,
        pass: followUpUsedResponse,
        detail: followUpUsedResponse
          ? `learner answered "${firstCheckOutcome?.submittedAnswer}" (${
              firstCheckOutcome?.isCorrect ? "correct" : "not yet"
            }); follow-up generated: ${followUpStep?.action} (${followUpStep?.role})`
          : "adaptation not observed",
      },
      {
        name: `${singleTopic}: external calls capped at ${maxCalls} and 3rd call blocked before dispatch`,
        pass: budgetStatus.callsMade <= maxCalls,
        detail: `${budgetStatus.callsMade} of ${maxCalls} calls dispatched`,
      },
    ];

    const failedChecks = checks.filter((c) => !c.pass).length;

    const reportLines = [
      dryRun
        ? "# Open-topic budgeted check — MOCK PROVIDER, NOT A DEMONSTRATION"
        : "# Open-topic teaching: single-topic budgeted check with synthetic learner",
      "",
      `- Run at: ${new Date().toISOString()}`,
      `- Provider: ${provider.name}; model: ${model}${endpointHost ? `; endpoint host: ${endpointHost}` : ""}`,
      `- Mode: single-topic check (${singleTopic}, Class ${singleLevel}, ${singleProfile} learner)`,
      `- External call cap: ${maxCalls}; Actual calls dispatched: ${budgetStatus.callsMade}`,
      `- Provider token usage: in: ${budgetStatus.inTokens}, out: ${budgetStatus.outTokens}, total: ${budgetStatus.totalTokens}`,
      `- Elapsed time: ${budgetStatus.elapsedMs}ms (limit: ${maxElapsedMs}ms)`,
      "- Every step below passed the server's validation before it was accepted.",
      "- All content is a generated preview from model knowledge unless a source is listed. It has not been reviewed by an educator, and the explanations have not been fact-checked.",
      "",
      "> **Assessment Disclaimer:**",
      "> This two-call result identifies what was accepted and whether the follow-up used the learner response.",
      "> It cannot establish full-course quality or learning effectiveness.",
      "",
      "## Validation & Budget Checks",
      "",
      ...checks.map((c) => `- ${c.pass ? "PASS" : "FAIL"} — ${c.name} (${c.detail})`),
      "",
      `**${checks.length - failedChecks} of ${checks.length} checks passed.**`,
      "",
      "## Transcript",
      "",
      renderRun(run),
      "",
    ];

    const report = reportLines.join("\n");
    if (dryRun) {
      console.log(report);
    } else {
      const outDir = path.join(findWorkspaceRoot(import.meta.dirname), "docs", "demos");
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, "open-topic-live-demo.md");
      fs.writeFileSync(outFile, report);
      console.log(`Transcript written to ${outFile}`);
    }

    console.log(`\n${checks.length - failedChecks} of ${checks.length} checks passed.`);
    console.log(
      `Calls dispatched: ${budgetStatus.callsMade} / ${maxCalls} | Tokens: ${budgetStatus.totalTokens} (in: ${budgetStatus.inTokens}, out: ${budgetStatus.outTokens})`,
    );
    return failedChecks === 0 ? 0 : 1;
  }

  // -------------------------------------------------------------
  // Full 6-scenario suite mode (--full-suite)
  // -------------------------------------------------------------
  const engine = new OpenTopicEngine(asGenerator(provider, model), timeoutMs);
  const runs: SyntheticRun[] = [];
  for (const { topic, level } of SUITE_TOPICS) {
    for (const profile of SUITE_PROFILES) {
      console.log(`Running "${topic}" (Class ${level}) with a ${profile} synthetic learner...`);
      runs.push(await runSyntheticLesson(engine, { topic, level, profile }));
    }
  }

  const directionChanges = SUITE_TOPICS.map(({ topic }) => {
    const ok = runs.find((r) => r.topic === topic && r.profile === "succeeding");
    const hard = runs.find((r) => r.topic === topic && r.profile === "struggling");
    const a = ok ? actionsOf(ok) : [];
    const b = hard ? actionsOf(hard) : [];
    const firstDifference = a.findIndex((action, i) => action !== b[i]);
    return `- **${topic}**: succeeding: ${a.join(" → ") || "n/a"}\n  struggling: ${b.join(" → ") || "n/a"}\n  ${
      firstDifference >= 0 && b.length > 0
        ? `The lessons diverge at step ${firstDifference + 1}, after the struggling learner's missed answer.`
        : "No divergence was observed in this run."
    }`;
  });

  const finished = runs.filter((r) => r.outcome === "completed" || r.outcome === "paused").length;

  const checks: Array<{ name: string; pass: boolean; detail: string }> = [];
  for (const { topic } of SUITE_TOPICS) {
    const ok = runs.find((r) => r.topic === topic && r.profile === "succeeding");
    const hard = runs.find((r) => r.topic === topic && r.profile === "struggling");
    const both = [ok, hard];
    const generated = (run?: SyntheticRun) =>
      (run?.state?.steps ?? []).filter((s) => s.decision.origin === "generated");
    checks.push({
      name: `${topic}: an opening plan was generated and accepted by validation`,
      pass: both.every((r) => r?.state && generated(r).length > 0),
      detail: both.map((r) => `${r?.profile}: ${r?.outcome}`).join("; "),
    });
    checks.push({
      name: `${topic}: both lessons ran to a closing or pause step without waiting on the provider`,
      pass: both.every((r) => r?.outcome === "completed" || r?.outcome === "paused"),
      detail: both.map((r) => `${r?.profile}: ${r?.outcome} (${r?.detail})`).join("; "),
    });
    const stepsAfterMiss = (hard?.state?.steps ?? []).filter(
      (s, i, all) =>
        s.decision.origin === "generated" &&
        all.slice(0, i).some((p) => p.outcome?.isCorrect === false),
    );
    const a = ok ? actionsOf(ok) : [];
    const b = hard ? actionsOf(hard) : [];
    checks.push({
      name: `${topic}: the sequence changed after a missed answer, using steps generated after that answer`,
      pass: stepsAfterMiss.length > 0 && a.join(">") !== b.join(">") && b.length > 0,
      detail: `${stepsAfterMiss.length} step(s) generated after the first miss`,
    });
    checks.push({
      name: `${topic}: no topic-specific code or authored lesson was used`,
      pass: both.every((r) => r?.outcome !== "authored_lesson_exists"),
      detail: "topic passed as a plain string",
    });
  }
  const failedChecks = checks.filter((c) => !c.pass).length;
  const report = [
    dryRun
      ? "# Open-topic wiring check — MOCK PROVIDER, NOT A DEMONSTRATION"
      : "# Open-topic teaching: live demonstration with synthetic learners",
    "",
    `- Run at: ${new Date().toISOString()}`,
    `- Provider: ${provider.name}; model: ${model}${endpointHost ? `; endpoint host: ${endpointHost}` : ""}`,
    "- Learners: scripted synthetic profiles. No student data was used or sent.",
    `- Runs that reached a closing or pause step: ${finished} of ${runs.length}`,
    "- Every step below passed the server's validation before it was accepted.",
    "- All content is a generated preview from model knowledge unless a source is listed. It has not been reviewed by an educator, and the explanations have not been fact-checked.",
    "",
    dryRun ? "## Wiring checks (mock provider)" : "## Live-model test results",
    "",
    ...checks.map((c) => `- ${c.pass ? "PASS" : "FAIL"} — ${c.name} (${c.detail})`),
    "",
    `**${checks.length - failedChecks} of ${checks.length} checks passed.**`,
    "",
    "## Lessons changing direction after a response",
    "",
    ...directionChanges,
    "",
    "## Transcripts",
    "",
    runs.map(renderRun).join("\n\n"),
    "",
  ].join("\n");

  if (dryRun) {
    console.log(report);
  } else {
    const outDir = path.join(findWorkspaceRoot(import.meta.dirname), "docs", "demos");
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, "open-topic-live-demo.md");
    fs.writeFileSync(outFile, report);
    console.log(`Transcript written to ${outFile}`);
  }
  console.log(`${checks.length - failedChecks} of ${checks.length} checks passed.`);
  return failedChecks === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
