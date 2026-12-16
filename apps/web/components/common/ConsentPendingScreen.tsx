"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Mascot } from "@/components/ui/Mascot";
import { CONSENT_PENDING_COPY } from "./login-helpers";
import { clearPwaUserCaches } from "@/components/pwa/PwaManager";

export interface ConsentPendingScreenProps {
  /** Optional override for switching accounts; defaults to calling logout and navigating to /login. */
  onSwitchStudent?: () => Promise<void> | void;
}

/**
 * Full-screen calm holding screen shown when a student's class or parent consent
 * has not yet been activated by their teacher.
 */
export function ConsentPendingScreen({ onSwitchStudent }: ConsentPendingScreenProps) {
  const router = useRouter();
  const [isSwitching, setIsSwitching] = useState(false);

  const handleSwitch = async () => {
    if (isSwitching) return;
    setIsSwitching(true);
    try {
      if (onSwitchStudent) {
        await onSwitchStudent();
        return;
      }
      try {
        await fetch("/api/v1/auth/logout", { method: "POST" });
        await clearPwaUserCaches();
      } catch {
        // Ignore network errors while clearing local session state
      }
      router.push("/login");
      router.refresh();
    } finally {
      setIsSwitching(false);
    }
  };

  return (
    <main className="min-h-screen bg-ground paper flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-[420px] flex flex-col items-center">
        <div
          className="mb-5 flex h-24 w-24 items-center justify-center rounded-full bg-tangerine-soft shadow-[0_0_0_8px_var(--tangerine-halo)]"
          aria-hidden="true"
        >
          <Mascot mood="thinking" size={76} />
        </div>

        <section
          aria-labelledby="consent-pending-heading"
          className="w-full rounded-[32px] bg-surface px-5 py-7 text-center shadow-[0_2px_0_var(--line),0_16px_40px_var(--card-shadow)]"
        >
          <h1
            id="consent-pending-heading"
            className="font-display font-bold text-[28px] leading-[1.15] text-ink"
          >
            {CONSENT_PENDING_COPY.heading}
          </h1>

          <p className="mt-3 font-body text-[17px] leading-[1.45] text-text">
            {CONSENT_PENDING_COPY.body}
          </p>

          <div className="mt-5 flex justify-center">
            <Button variant="text" type="button" onClick={handleSwitch} disabled={isSwitching}>
              {CONSENT_PENDING_COPY.switchLabel}
            </Button>
          </div>
        </section>
      </div>
    </main>
  );
}
