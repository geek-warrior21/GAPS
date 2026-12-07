"use client";

import React, { useState } from "react";
import type { ClassSettings } from "@gaps/contracts";
import { useApi } from "@/components/console/ConsoleUi";
import teacherMessages from "@/messages/groups/teacher.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const T = messages.teacher.settings;

/**
 * Session 16 (A1): the class settings a teacher can change. Today one switch, "Typed topics for
 * under-13s" (off by default). `basePath` is `/api/v1/teacher/cohorts/<id>`.
 */
export function ClassSettingsPanel({ basePath }: { readonly basePath: string }) {
  const settings = useApi<ClassSettings>(`${basePath}/settings`);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = async (next: ClassSettings) => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`${basePath}/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      setFailed(!res.ok);
      settings.reload();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const data = settings.data;
  return (
    <section
      className="space-y-3 rounded-[var(--radius-lg)] border border-line bg-surface p-4"
      data-testid="class-settings-panel"
      aria-labelledby="class-settings-heading"
    >
      <h2 id="class-settings-heading" className="font-body text-[17px] font-bold text-ink">
        {T.heading}
      </h2>
      {settings.error ? <p role="alert">{T.loadError}</p> : null}
      {data ? (
        <>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              role="switch"
              aria-checked={data.under13TypedTopics}
              aria-describedby="class-settings-under13-help"
              checked={data.under13TypedTopics}
              disabled={busy}
              onChange={(e) => void save({ under13TypedTopics: e.target.checked })}
              className="h-[22px] w-[22px] accent-primary ui-focus-ring"
              data-testid="class-settings-under13"
            />
            <span className="font-body text-[15px] font-semibold text-ink">{T.under13Label}</span>
          </label>
          <p id="class-settings-under13-help" className="font-body text-[14px] text-text">
            {T.under13Help}
          </p>
          {failed ? <p role="alert">{T.actionError}</p> : null}
        </>
      ) : null}
    </section>
  );
}
