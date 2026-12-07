"use client";

import React from "react";
import Link from "next/link";
import type { TeacherCohortOverviewResponse, TeacherFlagsResponse } from "@gaps/contracts";
import { DataTable, useApi } from "@/components/console/ConsoleUi";
import { AssignWorldsPanel } from "@/components/teacher/AssignWorldsPanel";
import { ClassSettingsPanel } from "@/components/teacher/ClassSettingsPanel";
import { InvitePanel } from "@/components/teacher/InvitePanel";
import { RemoveStudentButton } from "@/components/teacher/RemoveStudentButton";
import { Button } from "@/components/ui/Button";
import teacherMessages from "@/messages/groups/teacher.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const T = messages.teacher;

export function TeacherCohortClient({ cohortId }: { readonly cohortId: string }) {
  const id = encodeURIComponent(cohortId);
  const overview = useApi<TeacherCohortOverviewResponse>(`/api/v1/teacher/cohorts/${id}/overview`);
  const flags = useApi<TeacherFlagsResponse>(`/api/v1/teacher/flags?cohortId=${id}&status=open`);

  const [notice, setNotice] = React.useState<string | null>(null);

  /** E1.4: "Approve for my class" or "Report" on an AI-made item in the queue. */
  const itemAction = async (flagId: string, action: "approve-item" | "report-item") => {
    const res = await fetch(`/api/v1/teacher/flags/${encodeURIComponent(flagId)}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action === "report-item" ? { reason: "answer_looks_wrong" } : {}),
    });
    setNotice(
      res.ok ? (action === "approve-item" ? T.approvedForClass : T.reportedItem) : T.loadError,
    );
    flags.reload();
  };

  const resolve = async (flagId: string) => {
    await fetch(`/api/v1/teacher/flags/${encodeURIComponent(flagId)}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    flags.reload();
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
      <h1 className="font-display text-[26px] font-bold text-ink">
        {overview.data?.cohort.name ?? T.overviewHeading}
      </h1>
      <InvitePanel basePath={`/api/v1/teacher/cohorts/${id}`} onChanged={overview.reload} />
      <AssignWorldsPanel basePath={`/api/v1/teacher/cohorts/${id}`} />
      <ClassSettingsPanel basePath={`/api/v1/teacher/cohorts/${id}`} />
      {overview.error ? <p role="alert">{T.loadError}</p> : null}
      {!overview.data && !overview.error ? <p role="status">{T.loading}</p> : null}
      {overview.data ? (
        overview.data.students.length === 0 ? (
          <p>{T.noLearners}</p>
        ) : (
          <DataTable
            caption={T.overviewHeading}
            headers={[T.colLearner, T.colCanDo, T.colWorkOn, T.colSparks, T.colFlags, T.colActions]}
          >
            {overview.data.students.map((s) => (
              <tr key={s.id} className="border-t border-line" data-testid={`teacher-row-${s.id}`}>
                <td className="px-3 py-2">
                  <Link
                    href={`/teacher/cohorts/${id}/students/${encodeURIComponent(s.id)}`}
                    prefetch={false}
                    className="font-semibold text-primary-deep underline"
                    data-testid={`teacher-student-${s.id}`}
                  >
                    {s.displayName}
                  </Link>
                  {s.isNew ? (
                    <span
                      className="ml-2 inline-flex items-center rounded-full bg-primary-soft px-2 py-0.5 font-body text-[12px] font-bold text-primary-deep"
                      title={T.newChipLabel}
                      data-testid={`teacher-new-${s.id}`}
                    >
                      {T.newChip}
                      <span className="sr-only">{`: ${T.newChipLabel}`}</span>
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2">{s.demonstratedCount}</td>
                <td className="px-3 py-2">{s.needsSupportCount}</td>
                <td className="px-3 py-2">{s.sparksTotal}</td>
                <td className="px-3 py-2">{s.openFlagsCount}</td>
                <td className="px-3 py-2">
                  {s.canRemove ? (
                    <RemoveStudentButton
                      path={`/api/v1/teacher/cohorts/${id}/students/${encodeURIComponent(s.id)}/remove`}
                      studentName={s.displayName}
                      onRemoved={overview.reload}
                    />
                  ) : null}
                </td>
              </tr>
            ))}
          </DataTable>
        )
      ) : null}

      <section className="space-y-2" data-testid="teacher-review-queue">
        <h2 className="font-body text-[17px] font-bold text-ink">{T.reviewQueue}</h2>
        {notice ? (
          <p role="status" data-testid="teacher-item-notice">
            {notice}
          </p>
        ) : null}
        {flags.data && flags.data.flags.length === 0 ? <p>{T.noFlags}</p> : null}
        <ul className="space-y-2">
          {(flags.data?.flags ?? []).map((f) => (
            <li
              key={f.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-line bg-surface p-3"
              data-testid={`teacher-flag-${f.kind}`}
            >
              <span className="font-body text-[14px] text-ink">
                <strong>{f.kind}</strong> · {f.studentDisplayName ?? ""} · {f.summary}
                {f.packItemContext ? ` · ${f.packItemContext.promptPreview}` : ""}
              </span>
              <span className="flex flex-wrap gap-2">
                {f.packItemContext?.canApproveForClass &&
                f.packItemContext.trustStatus === "practice" ? (
                  f.packItemContext.classApproved ? (
                    <span className="font-body text-[13px] text-muted">{T.approvedForClass}</span>
                  ) : (
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => void itemAction(f.id, "approve-item")}
                      data-testid={`teacher-approve-${f.id}`}
                    >
                      {T.approveForClass}
                    </Button>
                  )
                ) : null}
                {f.packItemContext?.canApproveForClass ? (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => void itemAction(f.id, "report-item")}
                    data-testid={`teacher-report-${f.id}`}
                  >
                    {T.reportItem}
                  </Button>
                ) : null}
                <Button variant="secondary" size="md" onClick={() => void resolve(f.id)}>
                  {T.resolve}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
