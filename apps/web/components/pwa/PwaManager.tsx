"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/Button";
import {
  detectInstallPlatform,
  logPwaEvent,
  type BeforeInstallPromptEvent,
} from "@/lib/pwa/install";
import { shouldRegisterServiceWorker } from "@/lib/pwa/sw-policy";
import pwaMessages from "@/messages/groups/pwa.json";

let deferredPromptCache: BeforeInstallPromptEvent | null = null;

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredPromptCache;
}

export function clearDeferredInstallPrompt(): void {
  deferredPromptCache = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("gaps-pwa-install-change"));
  }
}

export async function clearPwaUserCaches(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      reg?.active?.postMessage({ type: "CLEAR_NON_SHELL_CACHES" });
    }
    if ("caches" in window) {
      const keys = await window.caches.keys();
      await Promise.all(
        keys.filter((k) => !k.startsWith("gaps-shell-")).map((k) => window.caches.delete(k)),
      );
    }
  } catch {
    // Non-fatal cleanup error
  }
}

export function PwaManager({ appVersion = "0.1.0" }: { appVersion?: string }) {
  const pathname = usePathname();
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const inSession = pathname?.startsWith("/session") ?? false;

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      deferredPromptCache = event as BeforeInstallPromptEvent;
      window.dispatchEvent(new Event("gaps-pwa-install-change"));
    };

    const onInstalled = () => {
      deferredPromptCache = null;
      window.dispatchEvent(new Event("gaps-pwa-install-change"));
      void logPwaEvent("app_installed", detectInstallPlatform());
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (
      !shouldRegisterServiceWorker({
        nodeEnv: process.env.NODE_ENV,
        protocol: window.location.protocol,
        hostname: window.location.hostname,
      })
    ) {
      return;
    }

    const hadController = Boolean(navigator.serviceWorker.controller);
    let cancelled = false;
    let refreshing = false;

    const onControllerChange = () => {
      if (!hadController || refreshing || window.location.pathname.startsWith("/session")) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    void navigator.serviceWorker
      .register(`/sw.js?v=${encodeURIComponent(appVersion)}`, { scope: "/" })
      .then((reg) => {
        if (cancelled) return;
        if (reg.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller && !cancelled) {
              setWaitingWorker(worker);
            }
          });
        });
      })
      .catch(() => {
        // Non-blocking SW registration
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, [appVersion]);

  if (!waitingWorker || inSession) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="pwa-update-toast"
      className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-[16px] border-2 border-line bg-surface px-4 py-3 shadow-lg"
    >
      <span className="font-body text-[14px] font-bold text-ink">{pwaMessages.updateReady}</span>
      <Button
        type="button"
        variant="primary"
        onClick={() => {
          waitingWorker.postMessage({ type: "SKIP_WAITING" });
        }}
      >
        {pwaMessages.updateButton}
      </Button>
    </div>
  );
}
