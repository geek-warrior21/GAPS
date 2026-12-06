"use client";

import React from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import sessionMessages from "@/messages/groups/session.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { session: sessionMessages };

const S = messages.session;

/**
 * Shown when an old tab tries to continue a session that has ended (a newer session started, or
 * the idle timeout): one short line and a way back Home.
 */
export function SessionEndedNotice() {
  return (
    <Card
      tone="surface"
      padding="lg"
      className="mx-auto max-w-md w-full text-center space-y-4"
      data-testid="session-ended"
    >
      <div className="mx-auto w-20 h-20 rounded-full bg-tangerine-soft flex items-center justify-center">
        <Mascot mood="thinking" size={64} />
      </div>
      <p role="status" className="font-body text-[16px] font-semibold text-ink leading-relaxed">
        {S.endedLine}
      </p>
      <Link
        href="/home"
        prefetch={false}
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-md)] bg-primary px-4 font-body text-[15px] font-bold text-surface ui-btn-primary"
      >
        {S.endedHome}
      </Link>
    </Card>
  );
}
