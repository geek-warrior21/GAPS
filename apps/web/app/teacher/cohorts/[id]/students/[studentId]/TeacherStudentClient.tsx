"use client";

import React from "react";
import type { TeacherStudentDetailResponse } from "@gaps/contracts";
import { useApi } from "@/components/console/ConsoleUi";
import { STATUS_LABELS } from "@/components/ui/StatusIcon";
import teacherMessages from "@/messages/groups/teacher.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const T = messages.teacher;

export function TeacherStudentClient({
  cohortId,
  studentId,
}: {
  readonly cohortId: string;
  readonly studentId: string;
}) {
  const { data, error } = useApi<TeacherStudentDetailResponse>(
    `/api/v1/teacher/cohorts/${encodeURIComponent(cohortId)}/students/${encodeURIComponent(studentId)}`,
  );
  return (
    <main className="mx-auto max-w-4xl px-4 py-6 space-y-5">
      {error ? <p role="alert">{T.loadError}</p> : null}
      {!data && !error ? <p role="status">{T.loading}</p> : null}
      {data ? (
        <>
          <h1 className="font-display text-[26px] font-bold text-ink">
            {data.student.displayName}
          </h1>
          <section className="space-y-2" data-testid="teacher-skills">
            <h2 className="font-body text-[17px] font-bold text-ink">{T.skillsHeading}</h2>
            {data.beliefs.length === 0 ? <p>{T.noSkills}</p> : null}
            <ul className="space-y-1 font-body text-[14px] text-ink">
              {data.beliefs.map((b) => (
                <li key={b.conceptId} data-testid={`teacher-skill-${b.conceptId}`}>
                  {b.title}: {STATUS_LABELS[b.status]}
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-3" data-testid="teacher-timeline">
            <h2 className="font-body text-[17px] font-bold text-ink">{T.timelineHeading}</h2>
            {data.sessions.length === 0 ? <p>{T.noSessions}</p> : null}
            {data.sessions.map((s) => (
              <article
                key={s.id}
                className="space-y-1 rounded-[var(--radius-md)] border border-line bg-surface p-3"
                data-testid="teacher-session"
              >
                <p className="font-body text-[14px] font-semibold text-ink">
                  {s.worldTitle ?? ""} · {s.focusConceptTitle ?? ""} · {s.mode} ·{" "}
                  {new Date(s.startedAt).toLocaleString()}
                </p>
                <p className="font-body text-[13px] text-muted">
                  {s.attemptsCount} {T.attempts} · {s.correctCount} {T.correct}
                </p>
                {s.trustSources && s.trustSources.length > 0 ? (
                  <p
                    className="font-body text-[13px] text-muted"
                    data-testid="teacher-trust-sources"
                  >
                    {T.masterySource} {s.trustSources.map((src) => T.trustSource[src]).join(", ")}
                  </p>
                ) : null}
                <div className="pt-1">
                  <h3 className="font-body text-[13px] font-bold text-ink">{T.whyThisLesson}</h3>
                  <p className="font-body text-[14px] text-ink" data-testid="teacher-plan-intent">
                    {s.plan.intent ?? T.noIntent}
                  </p>
                  {s.plan.movesUsed.length > 0 ? (
                    <p className="font-body text-[13px] text-muted">
                      {T.movesUsed}: {s.plan.movesUsed.join(", ")}
                    </p>
                  ) : null}
                </div>
              </article>
            ))}
          </section>
          {data.practiceStatuses.length > 0 ? (
            <section className="space-y-1">
              <h2 className="font-body text-[17px] font-bold text-ink">{T.practiceAiChecked}</h2>
              <ul className="font-body text-[14px] text-ink">
                {data.practiceStatuses.map((p) => (
                  <li key={p.conceptId}>
                    {p.title}: {p.status}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
