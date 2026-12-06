"use client";

import React, { useState } from "react";
import type { ClassInviteAction, ClassInviteResponse } from "@gaps/contracts";
import { useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import teacherMessages from "@/messages/groups/teacher.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const T = messages.teacher.invite;

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));
}

/**
 * "Invite learners": the class's invite code and link, the joining switch and "Make a new code".
 * `basePath` is `/api/v1/teacher/cohorts/<id>` or `/api/v1/admin/cohorts/<id>`.
 */
export function InvitePanel({
  basePath,
  onChanged,
}: {
  readonly basePath: string;
  readonly onChanged?: () => void;
}) {
  const invite = useApi<ClassInviteResponse>(`${basePath}/invite`);
  const [busy, setBusy] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const act = async (action: ClassInviteAction) => {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(`${basePath}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      setStatus(res.ok ? null : T.actionError);
      invite.reload();
      onChanged?.();
    } catch {
      setStatus(T.actionError);
    } finally {
      setBusy(false);
      setConfirmRotate(false);
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(fill(T.copied, { what: label }));
    } catch {
      setStatus(T.copyUnavailable);
    }
  };

  const data = invite.data;
  return (
    <section
      className="space-y-3 rounded-[var(--radius-lg)] border border-line bg-surface p-4"
      data-testid="invite-panel"
      aria-labelledby="invite-heading"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="invite-heading" className="font-body text-[17px] font-bold text-ink">
          {T.heading}
        </h2>
        {data ? (
          <span className="font-body text-[14px] text-text" data-testid="invite-members">
            {fill(T.members, { count: data.memberCount, max: data.max })}
          </span>
        ) : null}
      </div>
      {invite.error ? <p role="alert">{T.loadError}</p> : null}
      {data ? (
        <>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              role="switch"
              aria-checked={data.enabled}
              checked={data.enabled}
              disabled={busy}
              onChange={(e) => void act(e.target.checked ? "enable" : "disable")}
              className="h-[22px] w-[22px] accent-primary ui-focus-ring"
              data-testid="invite-switch"
            />
            <span className="font-body text-[15px] font-semibold text-ink">{T.switchLabel}</span>
          </label>

          {data.enabled && data.inviteCode ? (
            <div className="space-y-3">
              <p
                className="font-display text-[40px] font-extrabold tracking-[0.25em] text-ink"
                data-testid="invite-code"
                aria-label={fill(T.codeAria, { code: data.inviteCode.split("").join(" ") })}
              >
                {data.inviteCode}
              </p>
              <p className="break-all font-body text-[14px] text-text" data-testid="invite-link">
                {data.joinUrl}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => void copy(data.inviteCode ?? "", T.codeWord)}
                  data-testid="invite-copy-code"
                >
                  {T.copyCode}
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => void copy(data.joinUrl ?? "", T.linkWord)}
                  data-testid="invite-copy-link"
                >
                  {T.copyLink}
                </Button>
                <Button
                  variant="quiet"
                  size="md"
                  disabled={busy}
                  onClick={() => setConfirmRotate(true)}
                  data-testid="invite-rotate"
                >
                  {T.newCode}
                </Button>
              </div>
            </div>
          ) : (
            <p className="font-body text-[14px] text-text">{T.off}</p>
          )}

          {confirmRotate ? (
            <div
              role="group"
              aria-labelledby="rotate-heading"
              className="space-y-2 rounded-[var(--radius-md)] border-2 border-line bg-surface-2 p-3"
              data-testid="invite-rotate-confirm"
            >
              <h3 id="rotate-heading" className="font-body text-[15px] font-bold text-ink">
                {T.newCodeHeading}
              </h3>
              <p className="font-body text-[14px] text-text">{T.newCodeBody}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="md"
                  disabled={busy}
                  onClick={() => void act("rotate")}
                  data-testid="invite-rotate-confirm-button"
                >
                  {T.newCodeConfirm}
                </Button>
                <Button variant="quiet" size="md" onClick={() => setConfirmRotate(false)}>
                  {T.cancel}
                </Button>
              </div>
            </div>
          ) : null}
          {status ? (
            <p role="status" className="font-body text-[14px] text-text">
              {status}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
