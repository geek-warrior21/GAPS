"use client";

import React, { useState } from "react";
import type {
  AdminIntelGateResponse,
  AdminIntelMetricsResponse,
  CohortIntelSettingsDto,
  RestrictedAlternativesResponse,
} from "@gaps/contracts";
import { ConsoleFrame, DataTable, JsonBlock, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;
const MODES = ["off", "shadow", "on"] as const;
type Mode = (typeof MODES)[number];

const controlClass =
  "min-h-[44px] rounded-[var(--radius-md)] border border-line bg-surface px-2 font-body text-[14px] text-ink ui-focus-ring";

async function sendJson(path: string, method: "PUT" | "POST", body: unknown): Promise<boolean> {
  try {
    const res = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function CohortRow({ cohort, onSaved }: { cohort: CohortIntelSettingsDto; onSaved: () => void }) {
  const [draft, setDraft] = useState(cohort);
  const [gate, setGate] = useState<AdminIntelGateResponse | null>(null);
  const [saved, setSaved] = useState<boolean | null>(null);
  const save = async () => {
    const ok = await sendJson(
      `/api/v1/admin/cohorts/${encodeURIComponent(cohort.id)}/intel`,
      "PUT",
      {
        intelMode: draft.intelMode,
        exploreEnabled: draft.exploreEnabled,
        exploreRequestsEnabled: draft.exploreRequestsEnabled,
        allowBetaComponents: draft.allowBetaComponents,
        catalogOnly: draft.catalogOnly,
      },
    );
    setSaved(ok);
    if (ok) onSaved();
  };
  const checkGate = async () => {
    const res = await fetch(`/api/v1/admin/intel/gate?cohortId=${encodeURIComponent(cohort.id)}`);
    if (res.ok) setGate((await res.json()) as AdminIntelGateResponse);
  };
  return (
    <tr className="border-t border-line align-top" data-testid={`cohort-intel-${cohort.id}`}>
      <td className="px-3 py-2 font-semibold">{cohort.name}</td>
      <td className="px-3 py-2">
        <select
          aria-label={`${C.colIntelMode} ${cohort.name}`}
          className={controlClass}
          value={draft.intelMode}
          onChange={(e) => setDraft({ ...draft, intelMode: e.target.value as Mode })}
        >
          {MODES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </td>
      {(
        ["exploreEnabled", "exploreRequestsEnabled", "allowBetaComponents", "catalogOnly"] as const
      ).map((key) => (
        <td key={key} className="px-3 py-2">
          <input
            type="checkbox"
            className="h-6 w-6"
            aria-label={`${key} ${cohort.name}`}
            checked={draft[key]}
            onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
          />
        </td>
      ))}
      <td className="px-3 py-2 space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="md" onClick={() => void save()}>
            {C.save}
          </Button>
          <Button variant="secondary" size="md" onClick={() => void checkGate()}>
            {C.gateCheck}
          </Button>
        </div>
        {saved === true ? <span role="status">{C.actionDone}</span> : null}
        {saved === false ? <span role="alert">{C.actionError}</span> : null}
        {gate ? (
          <ul className="space-y-1 font-body text-[12px]">
            {gate.checks.map((c) => (
              <li key={c.id}>
                {c.pass ? C.gatePass : C.gateFail}: {c.label} ({c.actual} / {c.target})
              </li>
            ))}
          </ul>
        ) : null}
      </td>
    </tr>
  );
}

/** E2.4: month-to-date AI spend, the 50% / 80% warnings, the B4 daily topic cap, and raising it. */
function BudgetTile({
  budget,
  onRaised,
}: {
  readonly budget: NonNullable<AdminIntelMetricsResponse["budget"]>;
  readonly onRaised: () => void;
}) {
  const [cap, setCap] = useState("");
  const [state, setState] = useState<"idle" | "saved" | "error">("idle");
  const resume = async () => {
    const ok = await sendJson("/api/v1/admin/intel/credit", "POST", {});
    setState(ok ? "saved" : "error");
    if (ok) onRaised();
  };
  const warning =
    budget.warning === "cap"
      ? C.budgetAtCap
      : budget.warning === "80"
        ? C.budgetWarn80
        : budget.warning === "50"
          ? C.budgetWarn50
          : null;
  const raise = async () => {
    const capInr = Number(cap);
    if (!Number.isFinite(capInr) || capInr <= 0) return;
    const ok = await sendJson("/api/v1/admin/intel/budget", "PUT", { capInr });
    setState(ok ? "saved" : "error");
    if (ok) onRaised();
  };
  return (
    <section
      className="space-y-2 rounded-[var(--radius-md)] border border-line bg-surface p-3"
      data-testid="ai-budget-tile"
    >
      <h2 className="font-body text-[15px] font-bold text-ink">{C.budgetHeading}</h2>
      <p className="font-body text-[20px] font-bold text-ink" data-testid="ai-budget-spend">
        ₹{budget.monthToDateInr.toFixed(2)} / ₹{budget.capInr} ({budget.percentUsed}%)
      </p>
      {warning ? (
        <p
          role="alert"
          className="font-body text-[14px] font-bold text-orange-ink"
          data-testid="ai-budget-warning"
        >
          {warning}
        </p>
      ) : null}
      {budget.providerCredit?.pausedUntil ? (
        <p
          role="alert"
          className="font-body text-[14px] font-bold text-orange-ink"
          data-testid="ai-credit-alert"
        >
          {C.budgetCreditPaused.replace(
            "{until}",
            new Date(budget.providerCredit.pausedUntil).toLocaleString(),
          )}
        </p>
      ) : null}
      {budget.providerCredit?.pausedUntil ? (
        <Button
          variant="secondary"
          size="md"
          onClick={() => void resume()}
          data-testid="ai-credit-resume"
        >
          {C.budgetCreditResume}
        </Button>
      ) : budget.providerCredit?.exhaustedAt ? (
        <p className="font-body text-[14px] text-ink" data-testid="ai-credit-last">
          {C.budgetCreditLast.replace(
            "{at}",
            new Date(budget.providerCredit.exhaustedAt).toLocaleString(),
          )}
        </p>
      ) : null}
      <p className="font-body text-[14px] text-ink" data-testid="ai-daily-topic-cap">
        {C.budgetDailyTopicCap}: {budget.dailyTopicCap.cap ?? C.budgetNoTopicCap} ·{" "}
        {C.budgetTopicCost} ₹{budget.dailyTopicCap.avgTopicCostInr} (
        {budget.dailyTopicCap.costSource})
      </p>
      <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
        {C.budgetRaiseLabel}
        <input
          type="number"
          min={1}
          value={cap}
          onChange={(e) => setCap(e.target.value)}
          className="min-h-[44px] rounded-[var(--radius-md)] border border-line bg-surface px-3 text-[14px] ui-focus-ring"
        />
      </label>
      <Button
        variant="secondary"
        size="md"
        onClick={() => void raise()}
        data-testid="ai-budget-raise"
      >
        {C.budgetRaise}
      </Button>
      {state === "saved" ? <p role="status">{C.actionDone}</p> : null}
      {state === "error" ? <p role="alert">{C.actionError}</p> : null}
    </section>
  );
}

const GATE_OUTCOME_COLUMNS = [
  "allowed",
  "restricted",
  "blocked",
  "not_a_topic",
  "safety_concern",
] as const;

/** E3.2: topic gate outcomes per day by tier, flagged above 3× the 7-day average. */
/** Session 10: the graduation thresholds and rule version, read-only (they are settings). */
function OpsTile({ ops }: { readonly ops: NonNullable<AdminIntelMetricsResponse["ops"]> }) {
  const warn = ops.db.level === "amber" || ops.db.level === "red";
  return (
    <section className="space-y-2" data-testid="ops-readout">
      <h2 className="font-body text-[15px] font-bold text-ink">{C.opsHeading}</h2>
      <p
        className={`font-body text-[14px] ${warn ? "font-bold text-orange-ink" : "text-ink"}`}
        data-testid="ops-db-size"
        data-level={ops.db.level}
        {...(warn ? { role: "alert" } : {})}
      >
        {ops.db.limitMb === null
          ? C.opsDbSizeNoLimit.replace("{size}", String(ops.db.sizeMb))
          : C.opsDbSize
              .replace("{size}", String(ops.db.sizeMb))
              .replace("{limit}", String(ops.db.limitMb))
              .replace("{percent}", String(ops.db.percent))
              .replace("{level}", C.opsDbLevels[ops.db.level])}
      </p>
      <p className="font-body text-[14px] text-ink" data-testid="ops-last-tick">
        {C.opsLastTick} {ops.lastTickAt ?? C.opsNever}
      </p>
      <DataTable
        caption={C.opsStepHeading
          .replace("{days}", String(ops.stepSpeed.windowDays))
          .replace("{budget}", String(ops.stepSpeed.budgetP95Ms))}
        headers={[C.opsColStep, C.opsColCount, C.opsColP50, C.opsColP95, C.opsColBudget]}
      >
        {ops.stepSpeed.kinds.map((k) => (
          <tr key={k.kind} className="border-t border-line" data-testid={`ops-step-${k.kind}`}>
            <td className="px-3 py-2">{C.opsStepKinds[k.kind]}</td>
            <td className="px-3 py-2">{k.count}</td>
            <td className="px-3 py-2">{k.p50Ms ?? "—"}</td>
            <td className="px-3 py-2 font-bold">{k.p95Ms ?? "—"}</td>
            <td className={`px-3 py-2 ${k.overBudget ? "font-bold text-orange-ink" : ""}`}>
              {k.p95Ms === null ? "—" : k.overBudget ? C.opsOverBudget : C.opsWithinBudget}
            </td>
          </tr>
        ))}
      </DataTable>
    </section>
  );
}

function TrustThresholdsTile({
  trust,
}: {
  readonly trust: NonNullable<AdminIntelMetricsResponse["trust"]>;
}) {
  return (
    <section className="space-y-2" data-testid="trust-thresholds">
      <h2 className="font-body text-[15px] font-bold text-ink">{C.trustHeading}</h2>
      <p className="font-body text-[14px] text-ink">{C.trustLead}</p>
      {trust.invalid ? (
        <p
          role="alert"
          className="font-body text-[14px] font-bold text-orange-ink"
          data-testid="trust-invalid"
        >
          {C.trustInvalid} {trust.invalid}
        </p>
      ) : (
        <p className="font-body text-[14px] text-ink">
          {C.trustRuleVersion}: <code data-testid="trust-rule-version">{trust.ruleVersion}</code>
        </p>
      )}
      <DataTable
        caption={C.trustHeading}
        headers={[C.trustColThreshold, C.trustColValue, C.trustColDefault, C.trustColSetting]}
      >
        {trust.graduation.map((g) => (
          <tr key={g.key} className="border-t border-line align-top" data-testid={`trust-${g.key}`}>
            <td className="px-3 py-2">{C.trustLabels[g.key]}</td>
            <td className="px-3 py-2 font-bold">{g.value ?? "—"}</td>
            <td className="px-3 py-2">{g.defaultValue}</td>
            <td className="px-3 py-2">
              <code>{g.setting}</code>
            </td>
          </tr>
        ))}
      </DataTable>
    </section>
  );
}

function GateMonitoringTile({
  monitoring,
}: {
  readonly monitoring: NonNullable<AdminIntelMetricsResponse["gateMonitoring"]>;
}) {
  const rows = new Map<string, Map<string, { count: number; flagged: boolean }>>();
  for (const d of monitoring.days) {
    const key = `${d.day} · ${d.tier}`;
    const row = rows.get(key) ?? new Map<string, { count: number; flagged: boolean }>();
    row.set(d.outcome, { count: d.count, flagged: d.flagged });
    rows.set(key, row);
  }
  const flagged = monitoring.days.filter((d) => d.flagged);
  return (
    <section className="space-y-2" data-testid="gate-monitoring">
      <h2 className="font-body text-[15px] font-bold text-ink">{C.gateMonitoringHeading}</h2>
      {flagged.length > 0 ? (
        // The alert role sits on a wrapper: on the <ul> it would replace the list role and leave
        // the items without a list (axe "listitem").
        <div role="alert" data-testid="gate-monitoring-flags">
          <ul className="space-y-1 font-body text-[14px] font-bold text-orange-ink">
            {flagged.map((d) => (
              <li key={`${d.day}-${d.tier}-${d.outcome}`}>
                {d.day} · {d.tier} · {d.outcome}: {d.count} ({C.gateMonitoringAverage}{" "}
                {d.sevenDayAverage})
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="font-body text-[14px] text-ink">{C.gateMonitoringNoFlags}</p>
      )}
      <DataTable
        caption={C.gateMonitoringHeading}
        headers={[C.colDayTier, ...GATE_OUTCOME_COLUMNS]}
      >
        {[...rows.entries()].map(([key, row]) => (
          <tr key={key} className="border-t border-line align-top">
            <td className="px-3 py-2">{key}</td>
            {GATE_OUTCOME_COLUMNS.map((o) => {
              const cell = row.get(o);
              return (
                <td
                  key={o}
                  className={`px-3 py-2 ${cell?.flagged ? "font-bold text-orange-ink" : ""}`}
                >
                  {cell?.count ?? 0}
                  {cell?.flagged ? ` ${C.gateMonitoringFlag}` : ""}
                </td>
              );
            })}
          </tr>
        ))}
      </DataTable>
    </section>
  );
}

/** E3.2 (B2): map a restricted topic to a staff-written course, offered first to learners. */
function RestrictedAlternativesPanel() {
  const { data, error, reload } = useApi<RestrictedAlternativesResponse>(
    "/api/v1/admin/intel/restricted-alternatives",
  );
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "saved" | "error">("idle");
  const save = async (restrictedKey: string, courseId: string | null) => {
    const ok = await sendJson("/api/v1/admin/intel/restricted-alternatives", "PUT", {
      restrictedKey,
      courseId,
    });
    setState(ok ? "saved" : "error");
    if (ok) reload();
  };
  return (
    <section className="space-y-2" data-testid="restricted-alternatives">
      <h2 className="font-body text-[15px] font-bold text-ink">{C.restrictedAltHeading}</h2>
      <p className="font-body text-[14px] text-ink">{C.restrictedAltHelp}</p>
      {error ? <p role="alert">{C.loadError}</p> : null}
      {data ? (
        <DataTable
          caption={C.restrictedAltHeading}
          headers={[C.colRestrictedTopic, C.colAlternative, ""]}
        >
          {data.entries.map((e) => (
            <tr key={e.restrictedKey} className="border-t border-line align-top">
              <td className="px-3 py-2">{e.label}</td>
              <td className="px-3 py-2">
                {e.course ? `${e.course.title} (${e.course.id})` : C.restrictedAltNone}
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor={`alt-${e.restrictedKey}`}>
                    {C.restrictedAltCourseId}
                  </label>
                  <input
                    id={`alt-${e.restrictedKey}`}
                    value={drafts[e.restrictedKey] ?? ""}
                    onChange={(ev) =>
                      setDrafts((d) => ({ ...d, [e.restrictedKey]: ev.target.value }))
                    }
                    placeholder={C.restrictedAltCourseId}
                    className={controlClass}
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => {
                      const id = (drafts[e.restrictedKey] ?? "").trim();
                      if (id) void save(e.restrictedKey, id);
                    }}
                  >
                    {C.save}
                  </Button>
                  {e.course ? (
                    <Button
                      variant="text"
                      size="md"
                      onClick={() => void save(e.restrictedKey, null)}
                    >
                      {C.restrictedAltClear}
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
      {state === "saved" ? <p role="status">{C.actionDone}</p> : null}
      {state === "error" ? <p role="alert">{C.actionError}</p> : null}
    </section>
  );
}

export function IntelConsoleClient() {
  const { data, error, reload } = useApi<AdminIntelMetricsResponse>("/api/v1/admin/intel/metrics");
  const [individual, setIndividual] = useState<Mode | null>(null);
  const [titles, setTitles] = useState("");
  const [grade, setGrade] = useState("7");
  const [catalogState, setCatalogState] = useState<boolean | null>(null);

  const saveIndividual = async (mode: Mode) => {
    setIndividual(mode);
    await sendJson("/api/v1/admin/intel/individual", "PUT", { mode });
    reload();
  };
  const generate = async () => {
    const list = titles
      .split("\n")
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    if (list.length === 0) return;
    const gradeBand = grade === "college" || grade === "other" ? grade : Number(grade);
    setCatalogState(
      await sendJson("/api/v1/admin/catalog/courses", "POST", { titles: list, gradeBand }),
    );
  };

  return (
    <ConsoleFrame heading={C.intelHeading}>
      {error ? <p role="alert">{C.loadError}</p> : null}
      {!data && !error ? <p role="status">{C.loading}</p> : null}
      {data ? (
        <div className="space-y-6">
          {data.budget ? <BudgetTile budget={data.budget} onRaised={reload} /> : null}
          {data.ops ? <OpsTile ops={data.ops} /> : null}
          {data.trust ? <TrustThresholdsTile trust={data.trust} /> : null}
          {data.gateMonitoring ? <GateMonitoringTile monitoring={data.gateMonitoring} /> : null}
          <RestrictedAlternativesPanel />
          {data.models?.sameFamily ? (
            <p
              role="alert"
              className="rounded-[var(--radius-md)] border-2 border-feedback-line bg-orange-soft p-3 font-body text-[14px] font-bold text-orange-ink"
              data-testid="model-pair-warning"
            >
              {C.modelPairSameFamily}
            </p>
          ) : null}
          {data.models?.providerTerms ? (
            <p
              role="status"
              className="font-body text-[14px] font-bold text-ink"
              data-testid="provider-terms"
            >
              {data.models.providerTerms.confirmed
                ? C.providerTermsConfirmed
                : C.providerTermsPending}
            </p>
          ) : null}
          {data.models?.providerTerms ? (
            <p className="font-body text-[14px] text-ink" data-testid="provider-policy">
              {data.models.providerTerms.privacyPolicyUrl &&
              data.models.providerTerms.policyCheckedOn
                ? C.providerPolicyChecked
                    .replace("{date}", data.models.providerTerms.policyCheckedOn)
                    .replace("{url}", data.models.providerTerms.privacyPolicyUrl)
                : C.providerPolicyNotRecorded}
            </p>
          ) : null}
          {data.models?.cutOffs ? (
            <section className="space-y-2" data-testid="cut-offs">
              <h2 className="font-body text-[15px] font-bold text-ink">{C.cutOffsHeading}</h2>
              {data.models.cutOffs.length === 0 ? (
                <p className="font-body text-[14px] text-ink">{C.cutOffsNone}</p>
              ) : (
                <DataTable
                  caption={C.cutOffsHeading}
                  headers={[C.colPurpose, C.colRole, C.colCutOffs, C.colOutputCap]}
                >
                  {data.models.cutOffs.map((r) => (
                    <tr key={r.purpose} className="border-t border-line align-top">
                      <td className="px-3 py-2">{r.purpose}</td>
                      <td className="px-3 py-2">{r.role}</td>
                      <td className="px-3 py-2">{r.count}</td>
                      <td className="px-3 py-2">{r.cap ?? "—"}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </section>
          ) : null}
          {data.models ? <JsonBlock label={C.modelsHeading} value={data.models} /> : null}
          <JsonBlock
            label={C.metricsHeading}
            value={{
              plans: data.plans,
              explore: data.explore,
              byMode: data.vcgAndFrustrationByMode,
            }}
          />

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.cohortsHeading}</h2>
            <DataTable
              caption={C.cohortsHeading}
              headers={[
                C.colClass,
                C.colIntelMode,
                C.colExplore,
                C.colExploreRequests,
                C.colBeta,
                C.colCatalogOnly,
                "",
              ]}
            >
              {data.cohorts.map((c) => (
                <CohortRow key={c.id} cohort={c} onSaved={reload} />
              ))}
            </DataTable>
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.individualHeading}</h2>
            <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
              {C.individualMode}
              <select
                className={controlClass}
                value={individual ?? data.individualIntelMode}
                onChange={(e) => void saveIndividual(e.target.value as Mode)}
                data-testid="individual-intel-mode"
              >
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.catalogHeading}</h2>
            <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
              {C.catalogTitles}
              <textarea
                value={titles}
                onChange={(e) => setTitles(e.target.value)}
                rows={4}
                className="rounded-[var(--radius-md)] border border-line bg-surface p-3 text-[14px] ui-focus-ring"
              />
            </label>
            <label className="flex flex-col gap-1 font-body text-[13px] font-semibold text-ink">
              {C.catalogGrade}
              <select
                className={controlClass}
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
              >
                {["6", "7", "8", "9", "10", "11", "12", "college", "other"].map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="primary" size="md" onClick={() => void generate()}>
              {C.catalogGenerate}
            </Button>
            {catalogState === true ? <p role="status">{C.catalogQueued}</p> : null}
            {catalogState === false ? <p role="alert">{C.actionError}</p> : null}
          </section>
        </div>
      ) : null}
    </ConsoleFrame>
  );
}
