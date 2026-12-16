"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { clearDeferredInstallPrompt, getDeferredInstallPrompt } from "@/components/pwa/PwaManager";
import {
  canShowSessionInstallPrompt,
  detectInstallPlatform,
  isStandaloneInstalled,
  logPwaEvent,
  recordInstallDismissal,
  type BeforeInstallPromptEvent,
  type InstallPlatform,
} from "@/lib/pwa/install";
import pwaMessages from "@/messages/groups/pwa.json";

export function InstallPromptCard({ variant }: { variant: "session_end" | "profile" }) {
  const [installed, setInstalled] = useState(true);
  const [platform, setPlatform] = useState<InstallPlatform>("other");
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);
  const iosDialogRef = useRef<HTMLDialogElement>(null);
  const iosHeadingId = useId();
  const loggedShownRef = useRef(false);

  useEffect(() => {
    const syncState = () => {
      setInstalled(isStandaloneInstalled());
      setPlatform(detectInstallPlatform());
      setDeferredPrompt(getDeferredInstallPrompt());
    };
    syncState();
    window.addEventListener("gaps-pwa-install-change", syncState);
    return () => window.removeEventListener("gaps-pwa-install-change", syncState);
  }, []);

  const canRenderSessionEnd =
    variant === "session_end" &&
    !installed &&
    !dismissed &&
    canShowSessionInstallPrompt() &&
    (platform === "ios" || platform === "in_app" || deferredPrompt !== null);

  const canRenderProfile = variant === "profile" && !installed;
  const visible = canRenderSessionEnd || canRenderProfile;

  useEffect(() => {
    if (visible && !loggedShownRef.current) {
      loggedShownRef.current = true;
      void logPwaEvent("prompt_shown", platform);
    }
  }, [visible, platform]);

  if (!visible) return null;

  const handleChromeInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    clearDeferredInstallPrompt();
    if (choice.outcome === "accepted") {
      await logPwaEvent("prompt_accepted", platform);
      setDismissed(true);
    } else {
      recordInstallDismissal();
      await logPwaEvent("prompt_dismissed", platform);
      setDismissed(true);
    }
  };

  const handleDismiss = () => {
    recordInstallDismissal();
    setDismissed(true);
    void logPwaEvent("prompt_dismissed", platform);
  };

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
    } catch {
      // Clipboard fallback omitted
    }
  };

  return (
    <>
      <Card tone="surface" className="space-y-3" data-testid={`install-card-${variant}`}>
        <div>
          <h2 className="font-display text-[17px] font-bold text-ink">
            {platform === "in_app" ? pwaMessages.inAppTitle : pwaMessages.installTitle}
          </h2>
          <p className="font-body text-[14px] text-text">
            {platform === "in_app" ? pwaMessages.inAppBody : pwaMessages.installBody}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {platform === "in_app" ? (
            <Button type="button" variant="secondary" onClick={handleCopyLink}>
              {copied ? pwaMessages.linkCopied : pwaMessages.copyLink}
            </Button>
          ) : platform === "ios" ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                void logPwaEvent("prompt_accepted", "ios");
                iosDialogRef.current?.showModal();
              }}
            >
              {pwaMessages.installButton}
            </Button>
          ) : deferredPrompt ? (
            <Button type="button" variant="secondary" onClick={() => void handleChromeInstall()}>
              {pwaMessages.installButton}
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={handleCopyLink}>
              {copied ? pwaMessages.linkCopied : pwaMessages.copyLink}
            </Button>
          )}

          {variant === "session_end" && (
            <Button type="button" variant="quiet" onClick={handleDismiss}>
              {pwaMessages.installDismiss}
            </Button>
          )}
        </div>
      </Card>

      <dialog
        ref={iosDialogRef}
        aria-labelledby={iosHeadingId}
        className="w-[min(420px,calc(100vw-2rem))] rounded-[20px] border-2 border-line bg-surface p-6 text-ink shadow-xl overscroll-contain backdrop:bg-black/40"
      >
        <div className="space-y-4">
          <h3 id={iosHeadingId} className="font-display text-[19px] font-bold text-ink">
            {pwaMessages.iosTitle}
          </h3>
          <ol className="space-y-2 font-body text-[15px] text-text">
            <li>{pwaMessages.iosStep1}</li>
            <li>{pwaMessages.iosStep2}</li>
            <li>{pwaMessages.iosStep3}</li>
          </ol>
          <Button type="button" variant="primary" onClick={() => iosDialogRef.current?.close()}>
            {pwaMessages.iosClose}
          </Button>
        </div>
      </dialog>
    </>
  );
}
