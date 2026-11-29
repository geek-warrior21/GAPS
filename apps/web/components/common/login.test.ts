import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConsentPendingScreen } from "./ConsentPendingScreen";
import {
  CONSENT_PENDING_COPY,
  LOGIN_COPY,
  resolveGoogleLoginFeedback,
  resolveLoginFeedback,
  sanitizePinInput,
} from "./login-helpers";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

describe("Student login & consent-pending UI helpers", () => {
  it("sanitizes pasted or typed PIN input to 6 numeric digits", () => {
    expect(sanitizePinInput("33-33-33")).toBe("333333");
    expect(sanitizePinInput("abc123456789")).toBe("123456");
    expect(sanitizePinInput("12a4")).toBe("124");
  });

  it("maps 401/other failures to generic student-safe copy without field hints, and 423/offline to dedicated copy", () => {
    expect(resolveLoginFeedback({ status: 401 })).toEqual({
      kind: "wrong_details",
      message: "That didn't match. Check your class code, name and PIN, then try again.",
    });
    expect(resolveLoginFeedback({ status: 423 })).toEqual({
      kind: "locked",
      message: "Let's take a short break. You can try again in 15 minutes, or ask your teacher.",
    });
    expect(resolveLoginFeedback({ networkOffline: true })).toEqual({
      kind: "offline",
      message: "You're offline. Connect to the internet to sign in.",
    });
  });

  it("renders ConsentPendingScreen with paper background, thinking Mascot, and exact DESIGN.md copy", () => {
    const html = renderToStaticMarkup(React.createElement(ConsentPendingScreen));
    expect(html).toContain("bg-ground paper");
    expect(html).toContain(CONSENT_PENDING_COPY.heading);
    expect(html).toContain(CONSENT_PENDING_COPY.body);
    expect(html).toContain(CONSENT_PENDING_COPY.switchLabel);
    expect(html).toContain('aria-hidden="true"');
  });

  it("maps ?google= callback parameters to user-facing messages", () => {
    expect(resolveGoogleLoginFeedback("?google=cancelled")).toEqual({
      kind: "google_notice",
      message: LOGIN_COPY.googleCancelledMessage,
    });
    expect(resolveGoogleLoginFeedback("?google=expired")).toEqual({
      kind: "google_notice",
      message: LOGIN_COPY.googleExpiredMessage,
    });
    expect(resolveGoogleLoginFeedback("?google=failed")).toEqual({
      kind: "google_notice",
      message: LOGIN_COPY.googleNotAvailableMessage,
    });
    expect(resolveGoogleLoginFeedback("?google=staff_account")).toEqual({
      kind: "google_notice",
      message: LOGIN_COPY.googleStaffAccountMessage,
    });
    expect(resolveGoogleLoginFeedback("?google=no_account")).toBeNull();
    expect(resolveGoogleLoginFeedback("?google=unexpected")).toBeNull();
    expect(resolveGoogleLoginFeedback("")).toBeNull();
  });

  it("contains zero raw hex literals and zero forbidden copy in login and consent sources", () => {
    const files = [
      path.resolve(import.meta.dirname, "../../app/login/page.tsx"),
      path.resolve(import.meta.dirname, "./ConsentPendingScreen.tsx"),
      path.resolve(import.meta.dirname, "./GoogleSignInButton.tsx"),
      path.resolve(import.meta.dirname, "./login-helpers.ts"),
    ];
    const hexRe = /#[0-9a-fA-F]{3,8}\b/;
    const forbiddenCopyRe = /\b(wrong|failed|incorrect)\b/i;

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf8");
      expect(hexRe.test(content), `${filePath} contains raw hex`).toBe(false);
    }

    const studentCopy = [...Object.values(LOGIN_COPY), ...Object.values(CONSENT_PENDING_COPY)].join(
      " ",
    );
    expect(forbiddenCopyRe.test(studentCopy)).toBe(false);
  });
});
