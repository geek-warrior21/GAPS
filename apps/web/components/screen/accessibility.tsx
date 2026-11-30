"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export interface AccessibilityPrefs {
  readonly reducedMotion: boolean;
  readonly screenReader: boolean;
}

const DEFAULT_PREFS: AccessibilityPrefs = {
  reducedMotion: false,
  screenReader: false,
};

const AccessibilityContext = createContext<AccessibilityPrefs>(DEFAULT_PREFS);

export function AccessibilityProvider({
  value,
  children,
}: {
  readonly value: Partial<AccessibilityPrefs>;
  readonly children: React.ReactNode;
}) {
  const inherited = useContext(AccessibilityContext);
  return (
    <AccessibilityContext.Provider
      value={{
        reducedMotion: value.reducedMotion ?? inherited.reducedMotion,
        screenReader: value.screenReader ?? inherited.screenReader,
      }}
    >
      {children}
    </AccessibilityContext.Provider>
  );
}

/**
 * Resolves live OS reduced-motion preference merged with explicit provider or prop overrides.
 */
export function useScreenAccessibility(override?: Partial<AccessibilityPrefs>): AccessibilityPrefs {
  const ctx = useContext(AccessibilityContext);
  const [osReducedMotion, setOsReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setOsReducedMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return {
    reducedMotion: Boolean(override?.reducedMotion ?? (ctx.reducedMotion || osReducedMotion)),
    screenReader: Boolean(override?.screenReader ?? ctx.screenReader),
  };
}
