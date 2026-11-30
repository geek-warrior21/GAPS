"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { BridgeLinkDto, MyMapWorldDto } from "@gaps/contracts";
import { WorldIsland } from "./WorldIsland";
import { computeIslandSpiralLayout } from "./map-layout";

export interface MapCanvasProps {
  worlds: readonly MyMapWorldDto[];
  bridgeLinks: readonly BridgeLinkDto[];
  onOpenWorld: (world: MyMapWorldDto) => void;
  className?: string;
}

/**
 * Interactive My Map canvas laying out Worlds as islands in a golden-angle spiral,
 * connected by dotted bridge paths across shared prerequisites.
 */
export function MapCanvas({ worlds, bridgeLinks, onOpenWorld, className = "" }: MapCanvasProps) {
  const [zoomingWorldId, setZoomingWorldId] = useState<string | null>(null);
  const layout = useMemo(
    () => computeIslandSpiralLayout(worlds, bridgeLinks),
    [worlds, bridgeLinks],
  );

  const handleOpenIsland = (world: MyMapWorldDto) => {
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      onOpenWorld(world);
      return;
    }

    setZoomingWorldId(world.id);
    window.setTimeout(() => {
      onOpenWorld(world);
    }, 180);
  };

  if (worlds.length === 0) {
    return (
      <div
        data-testid="my-map-empty"
        className={`paper border border-line rounded-[var(--radius-xl)] p-8 text-center space-y-4 ${className}`}
      >
        <p className="font-display font-bold text-[22px] text-ink">
          Your map is waiting. Add a world to put the first island on it.
        </p>
        <Link
          href="/worlds/new"
          prefetch={false}
          className="ui-btn-primary inline-flex items-center justify-center min-h-[44px] px-5 rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-focus-ring"
        >
          Add a world
        </Link>
      </div>
    );
  }

  return (
    <div
      data-testid="my-map-canvas"
      className={`paper border border-line rounded-[var(--radius-xl)] overflow-auto max-w-full ${className}`}
    >
      <div className="min-w-full w-max flex justify-center">
        <div
          className={`relative transition-transform duration-200 ${
            zoomingWorldId ? "scale-[1.06]" : "scale-100"
          }`}
          style={{ width: layout.width, height: layout.height }}
        >
          <svg
            aria-hidden="true"
            width={layout.width}
            height={layout.height}
            className="absolute inset-0 pointer-events-none"
          >
            {layout.bridges.map((segment) => (
              <line
                key={segment.id}
                x1={segment.x1}
                y1={segment.y1}
                x2={segment.x2}
                y2={segment.y2}
                stroke="var(--primary-mid)"
                strokeWidth={2.5}
                strokeDasharray="6 6"
                strokeOpacity={0.75}
              />
            ))}
          </svg>

          {layout.islands.map((island) => (
            <WorldIsland
              key={island.world.id}
              world={island.world}
              cx={island.cx}
              cy={island.cy}
              radius={island.radius}
              index={island.index}
              zooming={zoomingWorldId === island.world.id}
              onOpen={handleOpenIsland}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
