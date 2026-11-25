"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

interface HeaderProps {
  displayName?: string;
  sparksTotal?: number;
}

export function Header({ displayName, sparksTotal = 0 }: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();

  const handleLogout = async () => {
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors on logout
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  const navLinks = [
    { label: "Home", href: "/home" },
    { label: "Learn", href: "/learn" },
    { label: "Play", href: "/play" },
    { label: "GapMap", href: "/gapmap" },
    { label: "Solve With Me", href: "/solve" },
  ];

  return (
    <header className="bg-white/95 backdrop-blur-sm border-b border-line shadow-xs sticky top-0 z-40 transition-shadow">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <Link
            href="/home"
            className="flex items-center gap-2.5 font-extrabold text-xl text-primary-deep shrink-0 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-xl"
          >
            <span className="w-9 h-9 rounded-xl bg-primary text-white font-body font-bold flex items-center justify-center text-lg shadow-xs group-hover:scale-105 transition-transform">
              G
            </span>
            <span className="font-display font-bold tracking-tight text-[22px] leading-none text-ink">
              Gaps
            </span>
          </Link>

          {/* Desktop Navigation */}
          {displayName && (
            <nav
              className="hidden md:flex items-center gap-1.5 sm:gap-2"
              aria-label="Main Navigation"
            >
              {navLinks.map((item) => {
                const isActive = pathname === item.href;
                const isSolve = item.href === "/solve";

                if (isSolve) {
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`min-h-11 px-3.5 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-1.5 border ${
                        isActive
                          ? "bg-primary text-white border-primary shadow-xs font-extrabold"
                          : "border-primary/25 bg-surface-2 text-primary hover:bg-primary/10 hover:border-primary/40"
                      } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
                    >
                      <span className="text-xs leading-none" aria-hidden="true">
                        ✦
                      </span>
                      <span>{item.label}</span>
                    </Link>
                  );
                }

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`min-h-11 px-3.5 py-2 rounded-xl text-sm font-bold transition-colors flex items-center ${
                      isActive
                        ? "bg-primary/10 text-primary font-extrabold"
                        : "text-muted hover:text-ink hover:bg-surface-2"
                    } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-3">
          {displayName && (
            <div className="flex items-center gap-1.5 px-3.5 min-h-10 rounded-full bg-honey-soft border border-honey/50 text-ink font-extrabold text-sm shadow-2xs tabular-nums shrink-0">
              <span className="text-honey-deep text-base leading-none" aria-hidden="true">
                ✦
              </span>
              <span>{sparksTotal} Sparks</span>
            </div>
          )}

          {displayName && (
            <>
              {/* Desktop student badge */}
              <div className="text-sm font-bold text-ink hidden lg:flex items-center gap-2 px-2.5 py-1 rounded-xl bg-surface-2 border border-line/60 shrink-0">
                <span
                  className="w-7 h-7 rounded-full bg-primary/10 text-primary font-extrabold text-xs flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  {(displayName.charAt(0) || "U").toUpperCase()}
                </span>
                <span>{displayName}</span>
              </div>

              {/* Vertical divider */}
              <div className="h-6 w-px bg-line hidden sm:block shrink-0" aria-hidden="true" />
            </>
          )}

          {displayName ? (
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-11 px-3.5 rounded-xl text-sm font-semibold text-muted hover:text-ink hover:bg-surface-2 border border-transparent hover:border-line transition-colors active:scale-98 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary shrink-0"
            >
              Sign out
            </button>
          ) : (
            <Link
              href="/login"
              className="min-h-11 px-4 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-deep transition-all shadow-xs flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary shrink-0"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>

      {/* Mobile Navigation bar */}
      {displayName && (
        <nav
          aria-label="Mobile Navigation"
          className="flex md:hidden items-center gap-1.5 border-t border-line/60 px-3 py-2 bg-surface-2/60 overflow-x-auto no-scrollbar scroll-smooth"
        >
          {navLinks.map((item) => {
            const isActive = pathname === item.href;
            const isSolve = item.href === "/solve";
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`min-h-11 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center justify-center shrink-0 ${
                  isActive
                    ? "bg-primary text-white shadow-xs"
                    : isSolve
                      ? "border border-primary/25 bg-surface text-primary hover:bg-primary/10"
                      : "text-muted hover:text-ink hover:bg-surface"
                } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
