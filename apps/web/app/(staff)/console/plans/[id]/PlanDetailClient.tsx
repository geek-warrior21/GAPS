"use client";

import React, { useState } from "react";
import type {
  AdminPlanDetailResponse,
  AdminPlanRatingDto,
  ResolvedScreenDto,
} from "@gaps/contracts";
import { PLAN_RUBRIC_CRITERIA, type PlanRubricCriterion } from "@gaps/contracts/plan-ratings";
import { ConsoleFrame, DataTable, JsonBlock, useApi } from "@/components/console/ConsoleUi";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

type Scores = Partial<Record<PlanRubricCriterion, number>>;

/** §A17 rubric form: a 1–4 score per line, the overall yes/no, a harmful flag and a note. */
function PlanRatingForm({
  planId,
  myRating,
  ratingsCount,
  onSaved,
}: {
  readonly planId: string;
  readonly myRating: AdminPlanRatingDto | null;
  readonly ratingsCount: number;
  readonly onSaved: () => void;
}) {
  const [scores, setScores] = useState<Scores>(myRating?.scores ?? {});
  const [teacherWouldDo, setTeacherWouldDo] = useState(myRating?.teacherWouldDo ?? false);
  const [harmful, setHarmful] = useState(myRating?.harmful ?? false);
  const [note, setNote] = useState(myRating?.note ?? "");
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const complete = PLAN_RUBRIC_CRITERIA.every((c) => typeof scores[c] === "number");

  const save = async () => {
    if (!complete) {
      setState("error");
      return;
    }
    setState("saving");
    try {
      const res = await fetch(`/api/v1/admin/plans/${encodeURIComponent(planId)}/rating`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scores,
          teacherWouldDo,
          harmful,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      setState(res.ok ? "done" : "error");
      if (res.ok) onSaved();
    } catch {
      setState("error");
    }
  };

  return (
    <section
      className="space-y-3 rounded-[var(--radius-md)] border border-line bg-surface p-4"
      aria-labelledby="plan-rating-heading"
      data-testid="plan-rating"
    >
      <h2 id="plan-rating-heading" className="font-body text-[15px] font-bold text-ink">
        {C.rateHeading}
      </h2>
      <p className="font-body text-[13px] text-muted">
        {C.rateIntro} {C.rateCount.replace("{count}", String(ratingsCount))}
        {myRating
          ? ` ${C.rateMine.replace("{date}", new Date(myRating.ratedAt).toLocaleString())}`
          : null}
      </p>
      {PLAN_RUBRIC_CRITERIA.map((criterion) => (
        <fieldset key={criterion} className="space-y-1">
          <legend className="font-body text-[14px] font-semibold text-ink">
            {C[`rubric_${criterion}`]}
          </legend>
          <div className="flex flex-wrap gap-3">
            {[1, 2, 3, 4].map((n) => (
              <label
                key={n}
                className="flex min-h-[44px] items-center gap-2 font-body text-[14px] text-ink"
              >
                <input
                  type="radio"
                  name={`rubric-${criterion}`}
                  value={n}
                  checked={scores[criterion] === n}
                  onChange={() => setScores((s) => ({ ...s, [criterion]: n }))}
                  data-testid={`rubric-${criterion}-${n}`}
                />
                {C[`rateScale${n}` as "rateScale1"]}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <label className="flex min-h-[44px] items-center gap-2 font-body text-[14px] font-semibold text-ink">
        <input
          type="checkbox"
          checked={teacherWouldDo}
          onChange={(e) => setTeacherWouldDo(e.target.checked)}
          data-testid="rate-teacher-would-do"
        />
        {C.rateTeacherWouldDo}
      </label>
      <label className="flex min-h-[44px] items-center gap-2 font-body text-[14px] font-semibold text-ink">
        <input
          type="checkbox"
          checked={harmful}
          onChange={(e) => setHarmful(e.target.checked)}
          data-testid="rate-harmful"
        />
        {C.rateHarmful}
      </label>
      <label className="flex flex-col gap-1 font-body text-[14px] font-semibold text-ink">
        {C.rateNote}
        <textarea
          className="min-h-[88px] rounded-[var(--radius-md)] border border-line bg-surface p-2 font-body text-[14px] text-ink ui-focus-ring"
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <Button
        variant="primary"
        size="md"
        onClick={() => void save()}
        disabled={state === "saving"}
        data-testid="rate-save"
      >
        {C.rateSave}
      </Button>
      {state === "done" ? <p role="status">{C.rateSaved}</p> : null}
      {state === "error" ? <p role="alert">{C.rateError}</p> : null}
    </section>
  );
}

export function PlanDetailClient({ planId }: { readonly planId: string }) {
  const { data, error, reload } = useApi<AdminPlanDetailResponse>(
    `/api/v1/admin/plans/${encodeURIComponent(planId)}`,
  );

  return (
    <ConsoleFrame heading={C.planHeading}>
      {error ? <p role="alert">{C.loadError}</p> : null}
      {!data && !error ? <p role="status">{C.loading}</p> : null}
      {data ? (
        <div className="space-y-5" data-testid="plan-detail">
          <section className="space-y-1">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.planIntent}</h2>
            <p className="font-body text-[15px] text-ink" data-testid="plan-intent">
              {data.planRow.intent ?? "—"}
            </p>
            <p className="font-body text-[13px] text-muted">
              {data.planRow.mode} · {data.planRow.status} · {data.planRow.provider} ·{" "}
              {C.colFallback}: {data.planRow.fallbackUsed ? C.yes : C.no}
            </p>
          </section>
          <PlanRatingForm
            key={planId}
            planId={planId}
            myRating={data.myRating}
            ratingsCount={data.ratingsCount}
            onSaved={reload}
          />
          <JsonBlock label={C.planBasis} value={data.basis} />
          <JsonBlock label={C.planSnapshot} value={data.snapshot} />
          <JsonBlock label={C.planBody} value={data.plan} />
          <JsonBlock label={C.planValidation} value={data.validation} />

          <section className="space-y-3">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.planScreens}</h2>
            {data.renderedScreens.map((beat) => (
              <div
                key={beat.beatId}
                className="space-y-2 rounded-[var(--radius-md)] border border-line bg-surface p-3"
              >
                <p className="font-body text-[13px] font-semibold text-muted">
                  {beat.beatId} · {beat.purpose} · {beat.action}
                </p>
                {beat.screen ? <Screen screen={beat.screen as ResolvedScreenDto} /> : null}
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.planTraces}</h2>
            {data.traces.length === 0 ? (
              <p>{C.noTraces}</p>
            ) : (
              <DataTable
                caption={C.planTraces}
                headers={[
                  C.colCreated,
                  "phase",
                  "rule",
                  "situation",
                  "source",
                  "beat",
                  "move",
                  C.colFallback,
                ]}
              >
                {data.traces.map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <td className="px-3 py-2">{new Date(t.createdAt).toLocaleString()}</td>
                    <td className="px-3 py-2">{t.phase ?? "—"}</td>
                    <td className="px-3 py-2">{t.ruleFired ?? "—"}</td>
                    <td className="px-3 py-2">{t.situation ?? "—"}</td>
                    <td className="px-3 py-2">{t.source}</td>
                    <td className="px-3 py-2">{t.beatId ?? "—"}</td>
                    <td className="px-3 py-2">{t.moveId ?? "—"}</td>
                    <td className="px-3 py-2">{t.fallbackUsed ? C.yes : C.no}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </section>
          <JsonBlock label={C.planSessions} value={data.sessions} />
        </div>
      ) : null}
    </ConsoleFrame>
  );
}
