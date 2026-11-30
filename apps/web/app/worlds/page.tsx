"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { WorldSummaryDto, WorldsHomeResponse, WorldsResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { Card } from "@/components/ui/Card";
import { WorldCard } from "@/components/worlds";

type WorldFilterTab = "active" | "paused" | "archived";

export default function WorldsPage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [worlds, setWorlds] = useState<WorldSummaryDto[]>([]);
  const [filter, setFilter] = useState<WorldFilterTab>("active");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshWorlds = useCallback(async () => {
    try {
      const worldsRes = await fetch("/api/v1/worlds?includeArchived=1");
      if (worldsRes.ok) {
        const worldsJson = (await worldsRes.json()) as WorldsResponse;
        setWorlds(worldsJson.worlds);
      }
    } catch {
      // Ignore background poll error
    }
  }, []);

  useEffect(() => {
    let active = true;
    let redirecting = false;

    async function initWorlds() {
      try {
        const [homeRes, worldsRes] = await Promise.all([
          fetch("/api/v1/home"),
          fetch("/api/v1/worlds?includeArchived=1"),
        ]);
        if (!active) return;
        if (homeRes.status === 401 || worldsRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }
        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as WorldsHomeResponse;
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          if (active) setHomeData(homeJson);
        }
        if (!worldsRes.ok) {
          throw new Error("Could not load your worlds.");
        }
        const worldsJson = (await worldsRes.json()) as WorldsResponse;
        if (active) setWorlds(worldsJson.worlds);
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load your worlds.");
        }
      } finally {
        if (active && !redirecting) setIsLoading(false);
      }
    }

    void initWorlds();
    return () => {
      active = false;
    };
  }, [router]);

  const hasPreparing = useMemo(() => worlds.some((w) => w.courseStatus === "preparing"), [worlds]);

  useEffect(() => {
    if (!hasPreparing) return;
    const timer = window.setInterval(() => {
      void refreshWorlds();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [hasPreparing, refreshWorlds]);

  const handleRestoreWorld = async (world: WorldSummaryDto) => {
    setBusyId(world.id);
    try {
      const res = await fetch(`/api/v1/worlds/${encodeURIComponent(world.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "active" }),
      });
      if (res.ok) {
        await refreshWorlds();
      }
    } finally {
      setBusyId(null);
    }
  };

  const counts = useMemo(
    () => ({
      active: worlds.filter((w) => w.status === "active").length,
      paused: worlds.filter((w) => w.status === "paused").length,
      archived: worlds.filter((w) => w.status === "archived").length,
    }),
    [worlds],
  );

  const visibleWorlds = useMemo(() => worlds.filter((w) => w.status === filter), [worlds, filter]);

  if (isLoading) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="font-body text-sm font-bold text-muted">Loading worlds…</p>
          </div>
        </main>
      </StudentShell>
    );
  }

  return (
    <StudentShell
      displayName={homeData?.student.displayName}
      sparksTotal={homeData?.student.sparksTotal}
    >
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-6 py-5 md:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display font-bold text-[28px] md:text-[34px] text-ink leading-[1.1]">
              Worlds
            </h1>
            <p className="font-body text-[15px] text-muted mt-1">
              Switch focus anytime. Your progress stays across every world.
            </p>
          </div>

          <Link
            href="/worlds/new"
            prefetch={false}
            data-testid="worlds-new-link"
            className="ui-btn-primary inline-flex items-center justify-center min-h-[44px] px-5 rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-focus-ring"
          >
            + New world
          </Link>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter worlds">
          {(
            [
              { id: "active", label: `Active (${counts.active})` },
              { id: "paused", label: `Taking a break (${counts.paused})` },
              { id: "archived", label: `Put away (${counts.archived})` },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                data-testid={`worlds-filter-${tab.id}`}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[44px] px-4 rounded-[var(--radius-md)] border font-body text-[14px] font-bold transition-colors cursor-pointer ui-focus-ring ${
                  active
                    ? "bg-primary-soft border-primary text-primary-deep"
                    : "bg-surface border-line text-muted hover:text-ink hover:bg-surface-2"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {error && (
          <Card tone="feedback" padding="md" role="status">
            <p className="font-body text-[15px] font-semibold text-ink">{error}</p>
          </Card>
        )}

        {visibleWorlds.length === 0 ? (
          <Card tone="surface" padding="lg" className="text-center space-y-3">
            <p className="font-display font-bold text-[20px] text-ink">
              {filter === "active"
                ? "No active worlds right now."
                : filter === "paused"
                  ? "No worlds taking a break."
                  : "No worlds put away."}
            </p>
            <p className="font-body text-[15px] text-muted">
              {filter === "active"
                ? "Add a world or bring back a world from another tab anytime."
                : "You can pause or put away a world from its page anytime."}
            </p>
            {filter === "active" && (
              <div>
                <Link
                  href="/worlds/new"
                  prefetch={false}
                  className="ui-btn-secondary inline-flex items-center justify-center min-h-[44px] px-5 rounded-[var(--radius-md)] font-body text-[14px] font-bold ui-focus-ring"
                >
                  Browse or start a world
                </Link>
              </div>
            )}
          </Card>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleWorlds.map((world) => (
              <WorldCard
                key={world.id}
                world={world}
                actionLabel={
                  busyId === world.id
                    ? "Updating…"
                    : filter === "paused"
                      ? "Resume world"
                      : filter === "archived"
                        ? "Bring back"
                        : undefined
                }
                onAction={filter === "active" ? undefined : handleRestoreWorld}
              />
            ))}
          </div>
        )}
      </main>
    </StudentShell>
  );
}
