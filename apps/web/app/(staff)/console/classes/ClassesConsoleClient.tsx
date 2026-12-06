"use client";

import React, { useState } from "react";
import type { AdminCohortListResponse, TeacherCohortOverviewResponse } from "@gaps/contracts";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import { InvitePanel } from "@/components/teacher/InvitePanel";
import { RemoveStudentButton } from "@/components/teacher/RemoveStudentButton";
import { Button } from "@/components/ui/Button";
import teacherMessages from "@/messages/groups/teacher.json";
import consoleMessages from "@/messages/en.console.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const C = consoleMessages.console;
const T = messages.teacher;

function ClassMembers({ cohortId, onChanged }: { cohortId: string; onChanged: () => void }) {
  const id = encodeURIComponent(cohortId);
  const overview = useApi<TeacherCohortOverviewResponse>(`/api/v1/teacher/cohorts/${id}/overview`);
  return (
    <section className="space-y-2" data-testid="console-class-members">
      <h3 className="font-body text-[15px] font-bold text-ink">{C.membersHeading}</h3>
      {overview.error ? <p role="alert">{C.loadError}</p> : null}
      {overview.data && overview.data.students.length === 0 ? <p>{T.noLearners}</p> : null}
      {overview.data && overview.data.students.length > 0 ? (
        <DataTable caption={C.membersHeading} headers={[T.colLearner, T.colActions]}>
          {overview.data.students.map((s) => (
            <tr key={s.id} className="border-t border-line" data-testid={`console-member-${s.id}`}>
              <td className="px-3 py-2 font-semibold">
                {s.displayName}
                {s.username ? <span className="text-muted">{` · @${s.username}`}</span> : null}
                {s.isNew ? (
                  <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[12px] font-bold text-primary-deep">
                    {T.newChip}
                  </span>
                ) : null}
              </td>
              <td className="px-3 py-2">
                <RemoveStudentButton
                  path={`/api/v1/admin/cohorts/${id}/students/${encodeURIComponent(s.id)}/remove`}
                  studentName={s.displayName}
                  onRemoved={() => {
                    overview.reload();
                    onChanged();
                  }}
                />
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </section>
  );
}

export function ClassesConsoleClient() {
  const list = useApi<AdminCohortListResponse>("/api/v1/admin/cohorts");
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <ConsoleFrame heading={C.classesHeading}>
      <p className="font-body text-[15px] text-text">{C.classesLead}</p>
      {list.error ? <p role="alert">{C.loadError}</p> : null}
      {!list.data && !list.error ? <p role="status">{C.loading}</p> : null}
      {list.data && list.data.cohorts.length === 0 ? <p>{C.noClasses}</p> : null}
      {list.data && list.data.cohorts.length > 0 ? (
        <DataTable
          caption={C.classesHeading}
          headers={[C.colClass, C.colMembers, C.colJoining, ""]}
        >
          {list.data.cohorts.map((c) => (
            <tr key={c.id} className="border-t border-line" data-testid={`console-class-${c.id}`}>
              <td className="px-3 py-2 font-semibold">{c.name}</td>
              <td className="px-3 py-2">{c.memberCount}</td>
              <td className="px-3 py-2">{c.selfJoinEnabled ? C.joiningOn : C.joiningOff}</td>
              <td className="px-3 py-2">
                <Button
                  variant="secondary"
                  size="md"
                  aria-pressed={selected === c.id}
                  onClick={() => setSelected(selected === c.id ? null : c.id)}
                >
                  {`${C.manage} ${c.name}`}
                </Button>
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
      {selected ? (
        <div className="space-y-4" data-testid="console-class-detail">
          <InvitePanel
            key={selected}
            basePath={`/api/v1/admin/cohorts/${encodeURIComponent(selected)}`}
            onChanged={list.reload}
          />
          <ClassMembers key={`m-${selected}`} cohortId={selected} onChanged={list.reload} />
        </div>
      ) : null}
    </ConsoleFrame>
  );
}
