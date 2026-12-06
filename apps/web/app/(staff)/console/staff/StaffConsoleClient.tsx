"use client";

import React, { useState } from "react";
import type { StaffListResponse, StaffMember } from "@gaps/contracts/staff-admin";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

export function StaffConsoleClient() {
  const list = useApi<StaffListResponse>("/api/v1/admin/staff");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const reset = async (member: StaffMember) => {
    if (!window.confirm(C.staffResetConfirm.replace("{name}", member.displayName))) return;
    setBusy(member.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/admin/staff/${encodeURIComponent(member.id)}/reset-totp`, {
        method: "POST",
      });
      setMessage(
        res.ok
          ? { ok: true, text: C.staffResetDone.replace("{name}", member.displayName) }
          : { ok: false, text: C.staffResetError },
      );
    } catch {
      setMessage({ ok: false, text: C.staffResetError });
    } finally {
      setBusy(null);
      list.reload();
    }
  };

  const setStatus = async (member: StaffMember, status: "active" | "disabled") => {
    const confirmText = status === "disabled" ? C.staffDisableConfirm : C.staffEnableConfirm;
    if (!window.confirm(confirmText.replace("{name}", member.displayName))) return;
    setBusy(member.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/admin/staff/${encodeURIComponent(member.id)}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const code = res.ok
        ? null
        : ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error
            ?.code;
      setMessage(
        res.ok
          ? {
              ok: true,
              text: (status === "disabled" ? C.staffDisabled : C.staffEnabled).replace(
                "{name}",
                member.displayName,
              ),
            }
          : {
              ok: false,
              text: code === "LAST_ACTIVE_ADMIN" ? C.staffLastAdmin : C.staffStatusError,
            },
      );
    } catch {
      setMessage({ ok: false, text: C.staffStatusError });
    } finally {
      setBusy(null);
      list.reload();
    }
  };

  return (
    <ConsoleFrame heading={C.staffHeading}>
      <p className="font-body text-[15px] text-text">{C.staffLead}</p>
      {message ? <p role={message.ok ? "status" : "alert"}>{message.text}</p> : null}
      {list.error ? <p role="alert">{C.loadError}</p> : null}
      {!list.data && !list.error ? <p role="status">{C.loading}</p> : null}
      {list.data && list.data.staff.length === 0 ? <p>{C.staffNone}</p> : null}
      {list.data && list.data.staff.length > 0 ? (
        <DataTable
          caption={C.staffHeading}
          headers={[
            C.staffColName,
            C.staffColEmail,
            C.staffColRole,
            C.staffColAuthenticator,
            C.staffColStatus,
            "",
          ]}
        >
          {list.data.staff.map((m) => (
            <tr key={m.id} className="border-t border-line" data-testid={`staff-${m.id}`}>
              <td className="px-3 py-2 font-semibold">
                {m.isSelf ? `${m.displayName} (${C.staffYou})` : m.displayName}
              </td>
              <td className="px-3 py-2">{m.email ?? ""}</td>
              <td className="px-3 py-2">{m.role}</td>
              <td className="px-3 py-2">{C.staffAuthenticator[m.authenticator]}</td>
              <td className="px-3 py-2">{C.staffStatus[m.active ? "active" : "disabled"]}</td>
              <td className="px-3 py-2 flex flex-wrap gap-2">
                {m.role === "staff_admin" && !m.isSelf && m.active ? (
                  <Button
                    variant="secondary"
                    size="md"
                    disabled={busy === m.id}
                    onClick={() => void reset(m)}
                  >
                    {`${C.staffReset} ${m.displayName}`}
                  </Button>
                ) : null}
                {!m.isSelf ? (
                  <Button
                    variant="secondary"
                    size="md"
                    disabled={busy === m.id}
                    onClick={() => void setStatus(m, m.active ? "disabled" : "active")}
                  >
                    {`${m.active ? C.staffDisable : C.staffEnable} ${m.displayName}`}
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </ConsoleFrame>
  );
}
