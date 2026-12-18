"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { SparksStar } from "@/components/ui/SparksStar";

export interface HeaderProps {
  displayName?: string;
  sparksTotal?: number;
}

export const PRIMARY_NAV_ITEMS = [
  { label: "Home", href: "/home" },
  { label: "Worlds", href: "/worlds" },
  { label: "Play", href: "/play" },
  { label: "My Map", href: "/map" },
] as const;

export function isRouteActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function ChatBubbleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

/**
 * Student top bar adhering to docs/DESIGN.md.
 * Renders a single semantic <header> swapping between the transparent mobile bar (<768px)
 * and white 1200px-bounded desktop bar (768px+), with Sign out relocated to /profile.
 */
export function Header({ displayName, sparksTotal = 0 }: HeaderProps) {
  const pathname = usePathname() || "";
  const initial = (displayName?.trim().charAt(0) || "G").toUpperCase();
  const solveActive = isRouteActive(pathname, "/solve");
  const profileActive = isRouteActive(pathname, "/profile");

  return (
    <header className="bg-transparent md:bg-surface md:border-b md:border-line md:sticky md:top-0 md:z-40">
      {/* Mobile (<768px): 16px side padding, no background */}
      <div className="flex md:hidden items-center justify-between gap-3 px-4 pt-3 pb-2">
        {displayName ? (
          <>
            <div className="flex items-center gap-2.5 min-w-0">
              <Link
                href="/profile"
                prefetch={false}
                aria-label={`Profile: ${displayName}`}
                aria-current={profileActive ? "page" : undefined}
                className={`min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center shrink-0 ui-focus-ring ${
                  profileActive ? "ring-2 ring-primary ring-offset-2" : ""
                }`}
              >
                <Avatar initial={initial} />
              </Link>
              <span className="font-display font-bold text-[22px] leading-tight text-ink truncate">
                Hi {displayName}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <SparksStar value={sparksTotal} />
              <span className="sr-only">Sparks</span>
              <Link
                key="mobile-header-solve"
                href="/solve"
                prefetch={false}
                aria-current={solveActive ? "page" : undefined}
                className={`min-h-[44px] h-11 px-3 rounded-[var(--radius-md)] border-2 inline-flex items-center gap-1.5 font-body font-bold text-[15px] leading-none transition-colors ui-focus-ring shrink-0 ${
                  solveActive
                    ? "bg-primary-soft border-primary text-primary-deep"
                    : "bg-surface border-line text-primary-deep hover:bg-surface-2"
                }`}
              >
                <ChatBubbleIcon />
                <span>Solve</span>
              </Link>
            </div>
          </>
        ) : (
          <>
            <Link
              key="mobile-header-logo"
              href="/home"
              className="min-w-[44px] min-h-[44px] px-1 inline-flex items-center gap-2 rounded-[var(--radius-md)] ui-focus-ring shrink-0"
            >
              <BrandLogo size={32} alt="" />
              <span className="font-display font-extrabold text-[24px] leading-none text-primary">
                gaps
              </span>
            </Link>
            <Link
              key="mobile-header-signin"
              href="/login"
              className="min-h-[44px] h-11 px-4 rounded-[var(--radius-md)] text-[15px] font-bold text-white bg-primary hover:bg-primary-deep inline-flex items-center justify-center transition-colors ui-focus-ring shrink-0"
            >
              Sign in
            </Link>
          </>
        )}
      </div>

      {/* Desktop (768px+): white bar, max-width 1200px, 24px padding */}
      <div className="hidden md:flex max-w-[1200px] w-full mx-auto px-6 py-3 items-center justify-between gap-4">
        <div className="flex items-center gap-6 min-w-0">
          <Link
            href="/home"
            className="min-w-[44px] min-h-[44px] px-1 inline-flex items-center gap-2 rounded-[var(--radius-md)] ui-focus-ring shrink-0"
          >
            <BrandLogo size={36} alt="" />
            <span className="font-display font-extrabold text-[26px] leading-none text-primary">
              gaps
            </span>
          </Link>

          {displayName && (
            <nav aria-label="Main Navigation" className="flex items-center gap-1.5">
              {PRIMARY_NAV_ITEMS.map((item) => {
                const isActive = isRouteActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    aria-current={isActive ? "page" : undefined}
                    className={`min-h-[44px] h-11 px-4 rounded-[var(--radius-md)] inline-flex items-center justify-center font-body text-[16px] font-semibold leading-none transition-colors ui-focus-ring ${
                      isActive
                        ? "bg-primary-soft text-primary"
                        : "text-muted hover:text-ink hover:bg-surface-2"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {displayName ? (
            <>
              <Link
                key="desktop-header-solve"
                href="/solve"
                prefetch={false}
                aria-current={solveActive ? "page" : undefined}
                className={`min-h-[44px] h-11 px-4 rounded-[var(--radius-md)] border-2 border-primary inline-flex items-center justify-center font-body font-bold text-[15px] leading-none transition-colors ui-focus-ring shrink-0 ${
                  solveActive
                    ? "bg-primary-soft text-primary"
                    : "bg-surface text-primary hover:bg-primary-soft"
                }`}
              >
                Solve with me
              </Link>
              <SparksStar value={sparksTotal} />
              <span className="sr-only">Sparks</span>
              <Link
                key="desktop-header-profile"
                href="/profile"
                prefetch={false}
                aria-label={`Profile: ${displayName}`}
                aria-current={profileActive ? "page" : undefined}
                className={`min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center transition-all ui-focus-ring shrink-0 ${
                  profileActive ? "ring-2 ring-primary ring-offset-2" : ""
                }`}
              >
                <Avatar initial={initial} />
                <span className="sr-only">{displayName}</span>
              </Link>
            </>
          ) : (
            <Link
              key="desktop-header-signin"
              href="/login"
              className="min-h-[44px] h-11 px-4 rounded-[var(--radius-md)] text-[15px] font-bold text-white bg-primary hover:bg-primary-deep inline-flex items-center justify-center transition-colors ui-focus-ring shrink-0"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
