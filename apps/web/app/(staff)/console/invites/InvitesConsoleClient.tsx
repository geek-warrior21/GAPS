"use client";

import React, { useState } from "react";
import type { AdminInviteCreateResponse, AdminInviteListResponse } from "@gaps/contracts";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;
const FIELD =
  "ui-focus-ring h-[44px] w-full rounded-[10px] border-2 border-line bg-surface px-3 font-body text-[15px] text-ink";

function CreateInviteForm({ onCreated }: { onCreated: () => void }) {
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("30");
  const [days, setDays] = useState("14");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [created, setCreated] = useState<AdminInviteCreateResponse | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/v1/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim(),
          maxUses: Number(maxUses),
          expiresInDays: Number(days),
        }),
      });
      if (res.status !== 201) throw new Error(String(res.status));
      setCreated((await res.json()) as AdminInviteCreateResponse);
      setLabel("");
      onCreated();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const link =
    created && typeof window !== "undefined"
      ? `${window.location.origin}/signup?invite=${encodeURIComponent(created.code)}`
      : null;

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="invite-create">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <label className="space-y-1 font-body text-[14px] font-semibold text-text">
          <span>{C.inviteLabel}</span>
          <input
            className={FIELD}
            value={label}
            maxLength={80}
            required
            onChange={(e) => setLabel(e.target.value)}
            data-testid="invite-label"
          />
        </label>
        <label className="space-y-1 font-body text-[14px] font-semibold text-text">
          <span>{C.inviteMaxUses}</span>
          <input
            className={FIELD}
            type="number"
            min={1}
            max={500}
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
            data-testid="invite-max-uses"
          />
        </label>
        <label className="space-y-1 font-body text-[14px] font-semibold text-text">
          <span>{C.inviteExpiresInDays}</span>
          <input
            className={FIELD}
            type="number"
            min={1}
            max={90}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            data-testid="invite-days"
          />
        </label>
      </div>
      <Button type="submit" variant="primary" size="md" disabled={busy || !label.trim()}>
        {busy ? C.inviteCreating : C.inviteCreate}
      </Button>
      {error ? <p role="alert">{C.inviteCreateError}</p> : null}
      {created ? (
        <div
          className="space-y-1 rounded-[10px] border-2 border-line bg-surface-2 p-3"
          role="status"
          data-testid="invite-new-code"
        >
          <p className="font-body text-[14px] text-text">{C.inviteNewCode}</p>
          <p className="font-display text-[22px] font-bold tracking-[0.15em] text-ink">
            {created.code}
          </p>
          {link ? (
            <p className="break-all font-body text-[14px] text-text">
              {C.inviteLink} {link}
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

export function InvitesConsoleClient() {
  const list = useApi<AdminInviteListResponse>("/api/v1/admin/invites");
  const [revoking, setRevoking] = useState<string | null>(null);

  const revoke = async (id: string) => {
    setRevoking(id);
    try {
      await fetch(`/api/v1/admin/invites/${encodeURIComponent(id)}/revoke`, { method: "POST" });
    } finally {
      setRevoking(null);
      list.reload();
    }
  };

  return (
    <ConsoleFrame heading={C.invitesHeading}>
      <p className="font-body text-[15px] text-text">{C.invitesLead}</p>
      {list.data ? (
        <p className="font-body text-[15px] font-semibold text-ink" data-testid="invite-mode">
          {list.data.signupMode === "invite" ? C.invitesModeInvite : C.invitesModeOpen}
        </p>
      ) : null}
      <CreateInviteForm onCreated={list.reload} />
      {list.error ? <p role="alert">{C.loadError}</p> : null}
      {!list.data && !list.error ? <p role="status">{C.loading}</p> : null}
      {list.data && list.data.invites.length === 0 ? <p>{C.inviteNone}</p> : null}
      {list.data && list.data.invites.length > 0 ? (
        <DataTable
          caption={C.invitesHeading}
          headers={[
            C.inviteColLabel,
            C.inviteColCode,
            C.inviteColUses,
            C.inviteColExpires,
            C.inviteColStatus,
            "",
          ]}
        >
          {list.data.invites.map((inv) => (
            <tr key={inv.id} className="border-t border-line" data-testid={`invite-${inv.id}`}>
              <td className="px-3 py-2 font-semibold">{inv.label}</td>
              <td className="px-3 py-2 font-display tracking-[0.1em]">{`…${inv.codeHint}`}</td>
              <td className="px-3 py-2">{`${inv.usedCount} / ${inv.maxUses}`}</td>
              <td className="px-3 py-2">{inv.expiresAt.slice(0, 10)}</td>
              <td className="px-3 py-2">{C.inviteStatus[inv.status]}</td>
              <td className="px-3 py-2">
                {inv.status === "active" ? (
                  <Button
                    variant="secondary"
                    size="md"
                    disabled={revoking === inv.id}
                    onClick={() => void revoke(inv.id)}
                  >
                    {`${C.inviteRevoke} ${inv.label}`}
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
