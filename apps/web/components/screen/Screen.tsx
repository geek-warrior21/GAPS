"use client";

import React from "react";
import type { ResolvedScreenDto } from "@gaps/contracts";
import type { ComponentId } from "@gaps/contracts/intel";
import { getComponentEntry } from "@gaps/registry";
import { TextFrameScreen } from "./components/FrameScreens";
import { useScreenAccessibility, type AccessibilityPrefs } from "./accessibility";
import { ScreenErrorBoundary, logScreenFallback } from "./error-boundary";
import { SCREEN_REGISTRY_MAP } from "./registry-map";
import type { ScreenActionCallbacks } from "./types";

export interface ScreenProps {
  readonly screen: ResolvedScreenDto;
  readonly callbacks?: ScreenActionCallbacks;
  readonly accessibility?: Partial<AccessibilityPrefs>;
  readonly className?: string;
}

function renderFallbackNode(
  originalId: string,
  fallbackId: ComponentId | undefined,
  content: unknown,
  callbacks: ScreenActionCallbacks | undefined,
  a11y: AccessibilityPrefs,
): React.ReactNode {
  if (fallbackId && fallbackId !== originalId && fallbackId in SCREEN_REGISTRY_MAP) {
    const fallbackEntry = getComponentEntry(fallbackId);
    const defaultFixture = fallbackEntry?.fixtures[0];
    if (fallbackEntry && defaultFixture) {
      const parsedFallback = fallbackEntry.spec.props.safeParse(defaultFixture.props);
      if (parsedFallback.success) {
        const FallbackComponent = SCREEN_REGISTRY_MAP[fallbackId];
        return (
          <div data-testid="screen-fallback" data-fallback-from={originalId}>
            <FallbackComponent
              props={parsedFallback.data as never}
              content={(content ?? defaultFixture.content) as never}
              callbacks={callbacks}
              a11y={a11y}
            />
          </div>
        );
      }
    }
  }

  return (
    <div data-testid="screen-fallback" data-fallback-from={originalId}>
      <TextFrameScreen
        props={{
          kind: "encouragement",
          text: "Let us keep going with the next step.",
        }}
        content={undefined as never}
        callbacks={callbacks}
        a11y={a11y}
      />
    </div>
  );
}

/**
 * Unified single Screen renderer for ResolvedScreen payloads (§A6 / §B5).
 * Validates component IDs and props against @gaps/registry; falls back cleanly
 * with structured client error logs rather than ever crashing a lesson.
 */
export function Screen({ screen, callbacks, accessibility, className = "" }: ScreenProps) {
  const a11y = useScreenAccessibility(accessibility);

  return (
    <div
      data-testid="screen-root"
      data-mood={screen.mood}
      data-reduced-motion={a11y.reducedMotion ? "true" : "false"}
      data-screen-reader={a11y.screenReader ? "true" : "false"}
      className={`space-y-4 ${className}`}
    >
      {screen.components.map((item, idx) => {
        const rawId = item.c as string;
        const registryEntry = getComponentEntry(rawId);
        const Component =
          rawId in SCREEN_REGISTRY_MAP ? SCREEN_REGISTRY_MAP[rawId as ComponentId] : undefined;

        if (!registryEntry || !Component) {
          logScreenFallback(rawId, "unknown_component_id");
          return (
            <React.Fragment key={`${rawId}-${idx}`}>
              {renderFallbackNode(
                rawId,
                registryEntry?.spec.fallbackId,
                item.content,
                callbacks,
                a11y,
              )}
            </React.Fragment>
          );
        }

        const parsedProps = registryEntry.spec.props.safeParse(item.props ?? {});
        if (!parsedProps.success) {
          logScreenFallback(rawId, "invalid_component_props");
          return (
            <React.Fragment key={`${rawId}-${idx}`}>
              {renderFallbackNode(
                rawId,
                registryEntry.spec.fallbackId,
                item.content,
                callbacks,
                a11y,
              )}
            </React.Fragment>
          );
        }

        const fallback = renderFallbackNode(
          rawId,
          registryEntry.spec.fallbackId,
          item.content,
          callbacks,
          a11y,
        );

        return (
          <ScreenErrorBoundary key={`${rawId}-${idx}`} componentId={rawId} fallback={fallback}>
            <div data-testid={`screen-component-${rawId}`}>
              <Component
                props={parsedProps.data as never}
                content={item.content as never}
                callbacks={callbacks}
                a11y={a11y}
              />
            </div>
          </ScreenErrorBoundary>
        );
      })}
    </div>
  );
}
