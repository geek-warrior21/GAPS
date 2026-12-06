"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import teacherMessages from "@/messages/groups/teacher.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { teacher: teacherMessages };

const T = messages.teacher.invite;

/** "Remove from class" with a confirm. `path` is the teacher or admin remove endpoint. */
export function RemoveStudentButton({
  path,
  studentName,
  onRemoved,
}: {
  readonly path: string;
  readonly studentName: string;
  readonly onRemoved: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!confirming) {
    return (
      <Button variant="text" onClick={() => setConfirming(true)} data-testid="remove-student">
        {T.remove}
      </Button>
    );
  }
  const remove = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (res.ok) {
        setConfirming(false);
        onRemoved();
      } else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="group" className="space-y-2" data-testid="remove-student-confirm">
      <p className="font-body text-[14px] text-ink">
        {T.removeHeading.replace("{name}", studentName)} {T.removeBody}
      </p>
      {failed ? <p role="alert">{T.actionError}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="md"
          disabled={busy}
          onClick={() => void remove()}
          data-testid="remove-student-confirm-button"
        >
          {T.removeConfirm}
        </Button>
        <Button variant="quiet" size="md" onClick={() => setConfirming(false)}>
          {T.cancel}
        </Button>
      </div>
    </div>
  );
}
