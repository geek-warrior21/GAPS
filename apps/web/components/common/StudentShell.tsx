"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Header, isRouteActive, PRIMARY_NAV_ITEMS } from "./Header";
import { LegalReacceptDialog } from "./LegalReacceptDialog";

export interface StudentShellProps {
  displayName?: string;
  sparksTotal?: number;
  /** Hides top and bottom navigation chrome (used on focused quest/boss/lesson routes). */
  hideShellBars?: boolean;
  children?: React.ReactNode;
  className?: string;
}

function TabIcon({ href }: { href: (typeof PRIMARY_NAV_ITEMS)[number]["href"] }) {
  switch (href) {
    case "/home":
      return (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
        </svg>
      );
    case "/worlds":
      return (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M3.6 9h16.8M3.6 15h16.8" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
        </svg>
      );
    case "/play":
      return (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 21V4" />
          <path d="M5 4h11l-2 4 2 4H5" />
        </svg>
      );
    case "/map":
      return (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="8" r="2.5" />
          <circle cx="10" cy="18" r="2.5" />
          <path d="M8.4 6.4l7.1 1.2M16.4 10l-4.8 6M6.7 8.4l2.5 7.2" />
        </svg>
      );
  }
}

/**
 * Shared student application shell wrapping Home, Learn, Play, GapMap, Solve, and Profile.
 * Uses --ground page surface with zero dark chrome, mobile bottom tab bar with bottom padding,
 * and responsive desktop top navigation bar.
 */
export function StudentShell({
  displayName,
  sparksTotal = 0,
  hideShellBars = false,
  children,
  className = "",
}: StudentShellProps) {
  const pathname = usePathname() || "";
  const showBottomTabs = Boolean(displayName) && !hideShellBars;

  return (
    <div
      className={`bg-ground text-text flex flex-col ${
        showBottomTabs
          ? "h-[100dvh] overflow-hidden md:h-auto md:min-h-screen md:overflow-visible"
          : "min-h-screen"
      } ${className}`}
    >
      <div
        data-testid="student-scroll-container"
        className={`flex-1 flex flex-col ${
          showBottomTabs ? "overflow-y-auto pb-6 md:overflow-visible md:pb-0" : ""
        }`}
      >
        {!hideShellBars && <Header displayName={displayName} sparksTotal={sparksTotal} />}
        {children}
      </div>
      <LegalReacceptDialog />

      {showBottomTabs && (
        <nav
          aria-label="Mobile Bottom Navigation"
          data-testid="mobile-bottom-nav"
          className="shrink-0 z-40 md:hidden bg-surface border-t border-line pt-[8px] px-[10px] pb-[calc(8px+env(safe-area-inset-bottom))]"
        >
          <div className="grid grid-cols-4 gap-1.5 w-full">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = isRouteActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-1 min-h-[56px] rounded-[18px] px-1 py-1.5 font-body text-[13px] font-semibold leading-none transition-colors ui-focus-ring ${
                    isActive
                      ? "bg-primary-soft text-primary"
                      : "text-muted hover:text-ink hover:bg-surface-2"
                  }`}
                >
                  <TabIcon href={item.href} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
