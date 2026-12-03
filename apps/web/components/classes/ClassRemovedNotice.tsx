"use client";

import React, { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CLASS_JOIN_COPY, fillTemplate } from "./class-join-helpers";

/**
 * One-time Home notice after a teacher or staff removed the learner from a class. It is marked
 * seen as soon as it shows, so it never comes back.
 */
export function ClassRemovedNotice() {
  const [className, setClassName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: unknown) => {
        const notice = (body as { user?: { classNotice?: { className?: string } } } | null)?.user
          ?.classNotice;
        if (!active || !notice?.className) return;
        setClassName(notice.className);
        void fetch("/api/v1/classes/notice/seen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  if (!className) return null;
  return (
    <Card
      tone="honey"
      role="status"
      data-testid="class-removed-notice"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm font-semibold text-ink">
        {fillTemplate(CLASS_JOIN_COPY.removedNotice, { className })}
      </p>
      <Button variant="quiet" size="md" onClick={() => setClassName(null)}>
        {CLASS_JOIN_COPY.removedDismiss}
      </Button>
    </Card>
  );
}
