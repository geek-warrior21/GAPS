"use client";

import React, { useState } from "react";
import type { ClassAssignmentsResponse } from "@gaps/contracts";
import { DataTable, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import teacherMessages from "@/messages/groups/teacher.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const T = messages.teacher.assign;

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));
}

/**
 * E5 (I6): "Assign a world" on the Class Overview. The teacher picks a ready catalog course and an
 * optional focus skill; every learner in the class gets the world. Shows progress per assigned
 * world. `basePath` is `/api/v1/teacher/cohorts/<id>`.
 */
export function AssignWorldsPanel({ basePath }: { readonly basePath: string }) {
  const data = useApi<ClassAssignmentsResponse>(`${basePath}/assignments`);
  const [courseId, setCourseId] = useState("");
  const [focusId, setFocusId] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const selected = data.data?.assignable.find((c) => c.courseId === courseId);

  const assign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(`${basePath}/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId, focusConceptId: focusId || null }),
      });
      if (!res.ok) setStatus(T.actionError);
      else {
        setCourseId("");
        setFocusId("");
      }
      data.reload();
    } catch {
      setStatus(T.actionError);
    } finally {
      setBusy(false);
    }
  };

  const unassign = async (assignmentId: string) => {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(`${basePath}/assignments/${encodeURIComponent(assignmentId)}`, {
        method: "DELETE",
      });
      if (!res.ok) setStatus(T.actionError);
      data.reload();
    } catch {
      setStatus(T.actionError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="space-y-4 rounded-[var(--radius-lg)] border border-line bg-surface p-4"
      data-testid="assign-panel"
      aria-labelledby="assign-heading"
    >
      <div className="space-y-1">
        <h2 id="assign-heading" className="font-body text-[17px] font-bold text-ink">
          {T.heading}
        </h2>
        <p className="font-body text-[14px] text-text">{T.intro}</p>
      </div>
      {status ? <p role="alert">{status}</p> : null}
      {data.data ? (
        <form onSubmit={(e) => void assign(e)} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 font-body text-[14px] text-ink">
            {T.worldLabel}
            <select
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setFocusId("");
              }}
              className="min-h-[44px] rounded-[var(--radius-md)] border border-line bg-surface-2 px-3"
              data-testid="assign-course"
            >
              <option value="">{T.chooseWorld}</option>
              {data.data.assignable.map((c) => (
                <option key={c.courseId} value={c.courseId}>
                  {c.aiMade ? T.aiMadeOption.replace("{title}", c.title) : c.title}
                </option>
              ))}
            </select>
          </label>
          {selected?.aiMade ? (
            <p className="font-body text-[13px] text-muted" data-testid="assign-ai-made">
              {T.aiMadeNote}
            </p>
          ) : null}
          <label className="flex flex-col gap-1 font-body text-[14px] text-ink">
            {T.focusLabel}
            <select
              value={focusId}
              onChange={(e) => setFocusId(e.target.value)}
              disabled={!selected}
              className="min-h-[44px] rounded-[var(--radius-md)] border border-line bg-surface-2 px-3"
              data-testid="assign-focus"
            >
              <option value="">{T.focusNone}</option>
              {selected?.concepts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          {selected?.concepts.find((c) => c.id === focusId)?.needsMoreQuestions ? (
            <p
              className="font-body text-[13px] text-muted"
              data-testid="assign-focus-needs-questions"
            >
              {T.focusNeedsMoreQuestions}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={busy || !courseId}
            data-testid="assign-submit"
          >
            {busy ? T.assigning : T.assignButton}
          </Button>
        </form>
      ) : null}
      {data.data && data.data.assignments.length === 0 ? <p>{T.none}</p> : null}
      {data.data?.assignments.map((a) => (
        <div key={a.id} className="space-y-2" data-testid={`assignment-${a.courseId}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-body text-[15px] font-bold text-ink">{a.title}</h3>
            <div className="flex items-center gap-3">
              <span className="font-body text-[13px] text-muted">{T.unassignNote}</span>
              <Button
                variant="quiet"
                size="md"
                disabled={busy}
                onClick={() => void unassign(a.id)}
                data-testid={`unassign-${a.courseId}`}
              >
                {T.unassign}
              </Button>
            </div>
          </div>
          {a.focusConcept ? (
            <p className="font-body text-[14px] text-text">
              {fill(T.focusLine, { title: a.focusConcept.title })}
            </p>
          ) : null}
          <DataTable
            caption={a.title}
            headers={[T.colLearner, T.colSkills, T.colFocus, T.colOpened]}
          >
            {a.learners.map((l) => (
              <tr key={l.studentId} className="border-t border-line">
                <td className="px-3 py-2">{l.displayName}</td>
                <td className="px-3 py-2">
                  {fill(T.skillsLine, { done: l.demonstrated, total: a.totalConcepts })}
                </td>
                <td className="px-3 py-2">
                  {l.focusDemonstrated === null
                    ? T.noFocus
                    : l.focusDemonstrated
                      ? T.focusShown
                      : T.focusNotYet}
                </td>
                <td className="px-3 py-2">
                  {l.lastOpenedAt
                    ? new Intl.DateTimeFormat("en-IN", {
                        dateStyle: "medium",
                        timeZone: "Asia/Kolkata",
                      }).format(new Date(l.lastOpenedAt))
                    : T.neverOpened}
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      ))}
    </section>
  );
}
