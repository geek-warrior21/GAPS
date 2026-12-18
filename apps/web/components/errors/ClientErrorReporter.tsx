"use client";

import { useEffect } from "react";
import { installClientErrorListeners } from "@/lib/client-error-reporter";

export function ClientErrorReporter({ appVersion }: { readonly appVersion: string }) {
  useEffect(() => installClientErrorListeners(appVersion), [appVersion]);
  return null;
}
