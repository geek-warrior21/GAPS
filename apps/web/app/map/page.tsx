"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MyMapResponse, WorldsHomeResponse } from "@gaps/contracts";
import { StudentShell } from "@/components/common/StudentShell";
import { Card } from "@/components/ui/Card";
import { MapCanvas } from "@/components/worlds";

export default function MyMapPage() {
  const router = useRouter();
  const [homeData, setHomeData] = useState<WorldsHomeResponse | null>(null);
  const [mapData, setMapData] = useState<MyMapResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadMap() {
      setIsLoading(true);
      setError(null);
      let redirecting = false;
      try {
        const [homeRes, mapRes] = await Promise.all([fetch("/api/v1/home"), fetch("/api/v1/map")]);
        if (!active) return;

        if (homeRes.status === 401 || mapRes.status === 401) {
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
          setHomeData(homeJson);
        }
        if (!mapRes.ok) {
          throw new Error("Could not load your map.");
        }
        setMapData((await mapRes.json()) as MyMapResponse);
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load your map.");
        }
      } finally {
        if (active && !redirecting) setIsLoading(false);
      }
    }

    void loadMap();
    return () => {
      active = false;
    };
  }, [router]);

  if (isLoading) {
    return (
      <StudentShell>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="font-body text-sm font-bold text-muted">Loading My Map…</p>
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
              My Map
            </h1>
            <p className="font-body text-[15px] text-muted mt-1">
              Each world is an island. Tap an island to open its map and next step.
            </p>
          </div>

          <Link
            href="/worlds/new"
            prefetch={false}
            className="ui-btn-secondary inline-flex items-center justify-center min-h-[44px] px-4 rounded-[var(--radius-md)] font-body text-[14px] font-bold ui-focus-ring"
          >
            + New world
          </Link>
        </div>

        {error && (
          <Card tone="feedback" padding="md" role="status">
            <p className="font-body text-[15px] font-semibold text-ink">{error}</p>
          </Card>
        )}

        {mapData && (
          <MapCanvas
            worlds={mapData.worlds}
            bridgeLinks={mapData.bridgeLinks}
            onOpenWorld={(world) => router.push(`/worlds/${encodeURIComponent(world.id)}`)}
          />
        )}
      </main>
    </StudentShell>
  );
}
