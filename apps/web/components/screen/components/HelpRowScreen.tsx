"use client";

import React, { useEffect, useRef } from "react";
import type { HelpRowProps } from "@gaps/registry";
import { getAnotherWayOptions } from "@/components/session/item-helpers";
import { Button } from "@/components/ui/Button";
import type { ScreenRenderContext } from "../types";

export interface HelpRowContent {
  /** Whether the "Another way" menu is open (the player owns this state). */
  readonly menuOpen?: boolean;
}

function LightbulbIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
      aria-hidden="true"
    >
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      <path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14" />
    </svg>
  );
}

function SwapArrowsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
      aria-hidden="true"
    >
      <path d="M7 10h14l-4-4" />
      <path d="M17 14H3l4 4" />
    </svg>
  );
}

function BookOpenIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
      aria-hidden="true"
    >
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  );
}

/** The learner's help controls beside an item: a hint, another way to see it, an example. */
export function HelpRowScreen({
  props,
  content,
  callbacks,
}: ScreenRenderContext<HelpRowProps, HelpRowContent>) {
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const menuOpen = Boolean(content?.menuOpen);
  const onCloseMenu = callbacks?.onCloseHelpMenu;
  const loadingHelp = Boolean(callbacks?.loadingHelp);

  useEffect(() => {
    if (!menuOpen || !onCloseMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        onCloseMenu();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMenu();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen, onCloseMenu]);

  const anotherWayOptions = getAnotherWayOptions({
    allowAiRephrase: Boolean(props.allowAiRephrase),
  });

  return (
    <div data-testid="help-row" className="flex flex-wrap items-center gap-2 relative">
      <Button
        variant="quiet"
        size="md"
        leadingIcon={<LightbulbIcon />}
        onClick={callbacks?.onHint}
        disabled={loadingHelp}
        data-testid="help-hint-btn"
        className="!min-h-[44px] h-[44px] !px-3 md:!px-4 text-[14px] md:text-[15px]"
      >
        Hint
      </Button>

      <div ref={menuWrapRef} className="relative">
        <Button
          variant="quiet"
          size="md"
          leadingIcon={<SwapArrowsIcon />}
          onClick={callbacks?.onToggleHelpMenu}
          disabled={loadingHelp}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          data-testid="help-another-way-btn"
          className="!min-h-[44px] h-[44px] !px-3 md:!px-4 text-[14px] md:text-[15px]"
        >
          Another way
        </Button>

        {menuOpen ? (
          <div
            role="menu"
            aria-label="Another way explanations"
            className="absolute left-0 top-[calc(100%+6px)] z-30 min-w-[210px] rounded-[var(--radius-md)] border border-line bg-surface p-1.5 shadow-[0_8px_24px_var(--card-shadow)]"
          >
            {anotherWayOptions.map((opt) => (
              <button
                key={opt.route}
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMenu?.();
                  if (opt.route !== "rephrase") {
                    callbacks?.onAnotherWay?.(opt.route);
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-[var(--radius-sm)] text-left font-body text-[15px] font-semibold text-primary-deep hover:bg-primary-soft transition-colors cursor-pointer ui-focus-ring"
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <Button
        variant="quiet"
        size="md"
        leadingIcon={<BookOpenIcon />}
        onClick={callbacks?.onWorkedExample}
        disabled={loadingHelp}
        data-testid="help-example-btn"
        className="!min-h-[44px] h-[44px] !px-3 md:!px-4 text-[14px] md:text-[15px]"
      >
        <span className="md:hidden">Example</span>
        <span className="hidden md:inline">Show me an example</span>
      </Button>
    </div>
  );
}
