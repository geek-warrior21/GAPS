"use client";

import React from "react";
import type { ResolvedScreenDto } from "@gaps/contracts";
import type { ComponentId } from "@gaps/contracts/intel";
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

function isRegistered(id: string): id is ComponentId {
  return Object.prototype.hasOwnProperty.call(SCREEN_REGISTRY_MAP, id);
}

function TextFrameFallback({
  originalId,
  callbacks,
  a11y,
}: {
  readonly originalId: string;
  readonly callbacks: ScreenActionCallbacks | undefined;
  readonly a11y: AccessibilityPrefs;
}) {
  return (
    <div data-testid="screen-fallback" data-fallback-from={originalId}>
      <TextFrameScreen
        props={{ kind: "encouragement", text: "Let us keep going with the next step." }}
        content={undefined as never}
        callbacks={callbacks}
        a11y={a11y}
      />
    </div>
  );
}

/** The spec's fallback component with its default fixture, or a plain text frame. */
function renderFallbackNode(
  originalId: string,
  fallbackId: ComponentId | undefined,
  content: unknown,
  callbacks: ScreenActionCallbacks | undefined,
  a11y: AccessibilityPrefs,
): React.ReactNode {
  if (fallbackId && fallbackId !== originalId && isRegistered(fallbackId)) {
    const Fallback = SCREEN_REGISTRY_MAP[fallbackId];
    return (
      <div data-testid="screen-fallback" data-fallback-from={originalId}>
        <Fallback
          useDefaultFixture
          content={content}
          callbacks={callbacks}
          a11y={a11y}
          renderFallback={() => (
            <TextFrameFallback originalId={originalId} callbacks={callbacks} a11y={a11y} />
          )}
        />
      </div>
    );
  }
  return <TextFrameFallback originalId={originalId} callbacks={callbacks} a11y={a11y} />;
}

/**
 * Unified single Screen renderer for ResolvedScreen payloads (§A6 / §B5).
 * Each component is code-split with its props schema and validates its own props; unknown ids
 * and invalid props fall back cleanly with structured client error logs, never a crash.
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
        if (!isRegistered(rawId)) {
          logScreenFallback(rawId, "unknown_component_id");
          return (
            <React.Fragment key={`${rawId}-${idx}`}>
              {renderFallbackNode(rawId, undefined, item.content, callbacks, a11y)}
            </React.Fragment>
          );
        }
        const Component = SCREEN_REGISTRY_MAP[rawId];
        return (
          <ScreenErrorBoundary
            key={`${rawId}-${idx}`}
            componentId={rawId}
            fallback={<TextFrameFallback originalId={rawId} callbacks={callbacks} a11y={a11y} />}
          >
            <div data-testid={`screen-component-${rawId}`}>
              <Component
                rawProps={item.props}
                content={item.content}
                callbacks={callbacks}
                a11y={a11y}
                renderFallback={(fallbackId, content) =>
                  renderFallbackNode(rawId, fallbackId, content, callbacks, a11y)
                }
              />
            </div>
          </ScreenErrorBoundary>
        );
      })}
    </div>
  );
}
