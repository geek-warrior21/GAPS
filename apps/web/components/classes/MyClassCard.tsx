"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ClassCodeEntryLazy } from "./ClassCodeEntryLazy";
import { CLASS_JOIN_COPY, fillTemplate } from "./class-join-helpers";

export interface MyClassInfo {
  readonly name: string;
  readonly schoolName: string;
  readonly canLeave: boolean;
}

/** Profile > "My class": join with a code, or see the class and (self-joined only) leave it. */
export function MyClassCard({
  initialClass,
  onChanged,
}: {
  readonly initialClass: MyClassInfo | null;
  readonly onChanged?: () => void;
}) {
  const [current, setCurrent] = useState<MyClassInfo | null>(initialClass);
  const [mode, setMode] = useState<"view" | "entry" | "confirm_leave">("view");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const leave = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/classes/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!res.ok) {
        setMessage(CLASS_JOIN_COPY.errors.generic);
        return;
      }
      setCurrent(null);
      setMode("view");
      setMessage(CLASS_JOIN_COPY.profile.left);
      onChanged?.();
    } catch {
      setMessage(CLASS_JOIN_COPY.errors.generic);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card tone="surface" className="space-y-4" data-testid="profile-class-card">
      <h2 className="font-display font-bold text-[20px] leading-tight text-ink">
        {CLASS_JOIN_COPY.profile.heading}
      </h2>

      {current ? (
        <div className="space-y-1">
          <p
            className="font-display font-bold text-[18px] text-ink"
            data-testid="profile-class-name"
          >
            {current.name}
          </p>
          <p className="text-sm text-text">{current.schoolName}</p>
          {!current.canLeave && (
            <p className="text-sm text-muted">{CLASS_JOIN_COPY.profile.schoolAdded}</p>
          )}
        </div>
      ) : mode !== "entry" ? (
        <p className="text-sm text-text leading-relaxed">{CLASS_JOIN_COPY.profile.none}</p>
      ) : null}

      {message && (
        <p
          role="status"
          className="text-sm font-semibold text-text"
          data-testid="profile-class-message"
        >
          {message}
        </p>
      )}

      {!current && mode === "view" && (
        <Button
          variant="primary"
          size="md"
          onClick={() => {
            setMessage(null);
            setMode("entry");
          }}
          data-testid="profile-join-class"
        >
          {CLASS_JOIN_COPY.profile.joinButton}
        </Button>
      )}

      {!current && mode === "entry" && (
        <ClassCodeEntryLazy
          onJoined={(joined) => {
            setCurrent({ name: joined.name, schoolName: joined.schoolName, canLeave: true });
            setMode("view");
            setMessage(fillTemplate(CLASS_JOIN_COPY.joined, { className: joined.name }));
            onChanged?.();
          }}
          onNotNow={() => setMode("view")}
        />
      )}

      {current?.canLeave && mode === "view" && (
        <Button
          variant="quiet"
          size="md"
          onClick={() => {
            setMessage(null);
            setMode("confirm_leave");
          }}
          data-testid="profile-leave-class"
        >
          {CLASS_JOIN_COPY.profile.leaveButton}
        </Button>
      )}

      {current?.canLeave && mode === "confirm_leave" && (
        <div
          role="group"
          aria-labelledby="leave-class-heading"
          className="rounded-[var(--radius-md)] border-2 border-line bg-surface-2 p-4 space-y-3"
          data-testid="profile-leave-confirm"
        >
          <h3 id="leave-class-heading" className="font-display font-bold text-[18px] text-ink">
            {fillTemplate(CLASS_JOIN_COPY.profile.leaveHeading, { className: current.name })}
          </h3>
          <p className="text-sm text-text leading-relaxed">{CLASS_JOIN_COPY.profile.leaveBody}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="primary"
              size="md"
              disabled={busy}
              onClick={() => void leave()}
              data-testid="profile-leave-confirm-button"
            >
              {busy ? CLASS_JOIN_COPY.profile.leaving : CLASS_JOIN_COPY.profile.leaveConfirm}
            </Button>
            <Button variant="quiet" size="md" disabled={busy} onClick={() => setMode("view")}>
              {CLASS_JOIN_COPY.profile.leaveCancel}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
