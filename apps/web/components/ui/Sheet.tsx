"use client";

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  headerMeta?: React.ReactNode;
  footer?: React.ReactNode;
  trigger?: React.ReactNode;
  onCloseAutoFocus?: (event: Event) => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * Accessible bottom sheet under 768px (14px top corners via --radius-lg, 44x5 grab handle)
 * and 420px right-side panel at 768px+. Built with @radix-ui/react-dialog.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  headerMeta,
  footer,
  trigger,
  onCloseAutoFocus,
  children,
  className = "",
}: SheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] transition-opacity" />
        <Dialog.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className={`fixed z-50 bg-surface text-text flex flex-col outline-none ui-sheet-panel inset-x-0 bottom-0 max-h-[85vh] rounded-t-[var(--radius-lg)] border-t border-line md:inset-y-0 md:right-0 md:left-auto md:bottom-0 md:w-[420px] md:max-w-[420px] md:max-h-none md:h-full md:rounded-t-none md:rounded-l-[var(--radius-lg)] md:border-t-0 md:border-l ${className}`}
        >
          {/* Mobile grab handle */}
          <div
            aria-hidden="true"
            className="w-[44px] h-[5px] rounded-full bg-line mx-auto mt-3 mb-1 shrink-0 md:hidden"
          />

          {/* Header */}
          <div className="flex items-start justify-between gap-3 px-5 pt-3 pb-4 border-b border-line shrink-0 sm:px-6 md:pt-5">
            <div className="space-y-1.5 min-w-0">
              <Dialog.Title className="font-display font-bold text-[24px] leading-tight text-ink">
                {title}
              </Dialog.Title>
              {headerMeta ? <div>{headerMeta}</div> : null}
              {description ? (
                <Dialog.Description className="text-[15px] text-muted leading-snug">
                  {description}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-[var(--radius-md)] inline-flex items-center justify-center text-ink hover:bg-surface-2 transition-colors cursor-pointer shrink-0 ui-focus-ring"
              >
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path
                    d="M5 5L15 15M15 5L5 15"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </Dialog.Close>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">{children}</div>

          {/* Optional Sticky Footer */}
          {footer ? (
            <div className="shrink-0 border-t border-line bg-surface px-5 py-4 sm:px-6">
              {footer}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
