"use client";

import React from "react";

/** Emits a structured client log without secrets or student PII when a component falls back. */
export function logScreenFallback(componentId: string, reason: string): void {
  /* eslint-disable-next-line no-console -- §B5 requires structured client error logging on fallback */
  if (typeof console !== "undefined" && typeof console.error === "function") {
    /* eslint-disable-next-line no-console -- §B5 requires structured client error logging on fallback */
    console.error(
      JSON.stringify({
        level: "error",
        event: "screen.component_fallback",
        componentId,
        reason,
      }),
    );
  }
}

interface BoundaryProps {
  readonly componentId: string;
  readonly fallback: React.ReactNode;
  readonly children: React.ReactNode;
}

interface BoundaryState {
  readonly hasError: boolean;
}

export class ScreenErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error): void {
    logScreenFallback(this.props.componentId, error.message || "render_exception");
  }

  override render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}
