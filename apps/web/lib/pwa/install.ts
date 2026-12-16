export type InstallPlatform = "chrome" | "ios" | "in_app" | "other";
export type PwaEventType =
  "prompt_shown" | "prompt_accepted" | "prompt_dismissed" | "app_installed";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

const DISMISS_COUNT_KEY = "gaps_pwa_dismiss_count";
const DISMISS_UNTIL_KEY = "gaps_pwa_dismiss_until";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DISMISSALS = 3;

export function isStandaloneInstalled(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof window.matchMedia === "function") {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
  }
  return false;
}

export function detectInstallPlatform(uaInput?: string): InstallPlatform {
  const ua = uaInput ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (/(WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger)/i.test(ua)) {
    return "in_app";
  }
  if (/iPhone|iPad|iPod/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)) {
    return "ios";
  }
  if (/Chrome|Chromium|Edg\//i.test(ua) && !/OPR|Opera/i.test(ua)) {
    return "chrome";
  }
  return "other";
}

export function canShowSessionInstallPrompt(nowMs: number = Date.now()): boolean {
  if (typeof window === "undefined") return false;
  if (isStandaloneInstalled()) return false;
  try {
    const count = Number(window.localStorage.getItem(DISMISS_COUNT_KEY) ?? "0");
    if (Number.isFinite(count) && count >= MAX_DISMISSALS) return false;
    const until = Number(window.localStorage.getItem(DISMISS_UNTIL_KEY) ?? "0");
    if (Number.isFinite(until) && until > nowMs) return false;
  } catch {
    return false;
  }
  return true;
}

export function recordInstallDismissal(nowMs: number = Date.now()): void {
  if (typeof window === "undefined") return;
  try {
    const prev = Number(window.localStorage.getItem(DISMISS_COUNT_KEY) ?? "0");
    const next = (Number.isFinite(prev) ? prev : 0) + 1;
    window.localStorage.setItem(DISMISS_COUNT_KEY, String(next));
    window.localStorage.setItem(DISMISS_UNTIL_KEY, String(nowMs + SNOOZE_MS));
  } catch {
    // Ignore storage errors
  }
}

export async function logPwaEvent(
  eventType: PwaEventType,
  platform: InstallPlatform = detectInstallPlatform(),
): Promise<void> {
  if (typeof fetch !== "function") return;
  try {
    const res = await fetch("/api/v1/pwa/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventType, platform }),
    });
    await res.arrayBuffer().catch(() => undefined);
  } catch {
    // Non-blocking telemetry
  }
}
