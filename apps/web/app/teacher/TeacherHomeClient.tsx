"use client";

import React from "react";
import Link from "next/link";
import type { TeacherCohortsResponse } from "@gaps/contracts";
import { DataTable, useApi } from "@/components/console/ConsoleUi";
import teacherMessages from "@/messages/groups/teacher.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const T = messages.teacher;

export function TeacherHomeClient() {
  const { data, error } = useApi<TeacherCohortsResponse>("/api/v1/teacher/cohorts");
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-4">
      <h1 className="font-display text-[26px] font-bold text-ink">{T.title}</h1>
      {error ? <p role="alert">{T.loadError}</p> : null}
      {!data && !error ? <p role="status">{T.loading}</p> : null}
      {data ? (
        <DataTable caption={T.title} headers={[T.colClass, T.colStudents, T.colFlags]}>
          {data.cohorts.map((c) => (
            <tr key={c.id} className="border-t border-line">
              <td className="px-3 py-2">
                <Link
                  href={`/teacher/cohorts/${c.id}`}
                  prefetch={false}
                  className="font-semibold text-primary-deep underline"
                  data-testid={`teacher-cohort-${c.id}`}
                >
                  {c.name}
                </Link>
              </td>
              <td className="px-3 py-2">{c.studentCount}</td>
              <td className="px-3 py-2">{c.openFlagsCount}</td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </main>
  );
}
