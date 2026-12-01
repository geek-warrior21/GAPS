"use client";

import React from "react";
import type { ComponentId } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "@gaps/registry";
import type { AccessibilityPrefs } from "./accessibility";
import { logScreenFallback } from "./error-boundary";
import type { ScreenActionCallbacks, ScreenRenderContext } from "./types";

export interface BoundScreenProps {
  /** Props as the screen named them; validated against the component's schema here. */
  readonly rawProps?: unknown;
  readonly content?: unknown;
  readonly callbacks?: ScreenActionCallbacks;
  readonly a11y: AccessibilityPrefs;
  /** Render with the component's first fixture (used when it stands in as a fallback). */
  readonly useDefaultFixture?: boolean;
  /** Called when the props are invalid, with the spec's fallback id. */
  readonly renderFallback: (
    fallbackId: ComponentId | undefined,
    content: unknown,
  ) => React.ReactNode;
}

export type BoundScreenComponent = React.ComponentType<BoundScreenProps>;

/**
 * Binds a registered component's spec to its renderer. The props parse lives here, inside the
 * component's own chunk, so the screen renderer itself carries no schemas.
 */
export function bindScreenComponent<P, C>(
  entry: RegisteredComponent<P>,
  Component: (ctx: ScreenRenderContext<P, C>) => React.ReactNode,
): BoundScreenComponent {
  function BoundScreenComponentImpl({
    rawProps,
    content,
    callbacks,
    a11y,
    useDefaultFixture,
    renderFallback,
  }: BoundScreenProps) {
    const fixture = useDefaultFixture ? entry.fixtures[0] : undefined;
    const parsed = entry.spec.props.safeParse(fixture ? fixture.props : (rawProps ?? {}));
    if (!parsed.success) {
      logScreenFallback(entry.spec.id, "invalid_component_props");
      return <>{renderFallback(entry.spec.fallbackId, content)}</>;
    }
    return (
      <Component
        props={parsed.data}
        content={(content ?? fixture?.content) as C}
        callbacks={callbacks}
        a11y={a11y}
      />
    );
  }
  BoundScreenComponentImpl.displayName = `Screen(${entry.spec.id})`;
  return BoundScreenComponentImpl;
}
