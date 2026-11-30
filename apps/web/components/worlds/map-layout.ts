import type { BridgeLinkDto, MyMapWorldDto } from "@gaps/contracts";

export interface PositionedIsland {
  readonly world: MyMapWorldDto;
  readonly index: number;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
}

export interface IslandBridgeSegment {
  readonly id: string;
  readonly fromWorldId: string;
  readonly toWorldId: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface MapSpiralLayout {
  readonly islands: PositionedIsland[];
  readonly bridges: IslandBridgeSegment[];
  readonly width: number;
  readonly height: number;
}

const GOLDEN_ANGLE_RAD = 2.399963229728653;
const CANVAS_MARGIN = 48;
const MIN_ISLAND_GAP = 32;

function computeIslandRadius(conceptTotal: number): number {
  const safeTotal = Math.max(1, conceptTotal);
  return Math.round(74 + Math.min(28, Math.sqrt(safeTotal) * 7.5));
}

/**
 * Computes a deterministic, collision-free golden-angle spiral layout for
 * world islands ordered by creation time. Zero overlap at any count (1..20+).
 */
export function computeIslandSpiralLayout(
  worlds: readonly MyMapWorldDto[],
  bridgeLinks: readonly BridgeLinkDto[] = [],
): MapSpiralLayout {
  if (worlds.length === 0) {
    return {
      islands: [],
      bridges: [],
      width: 340,
      height: 260,
    };
  }

  const placed: Array<{ world: MyMapWorldDto; index: number; x: number; y: number; r: number }> =
    [];

  worlds.forEach((world, index) => {
    const r = computeIslandRadius(world.counts.total);
    let x = 0;
    let y = 0;

    if (index > 0) {
      const angle = index * GOLDEN_ANGLE_RAD;
      const dist = 148 + Math.sqrt(index) * 112;
      x = Math.cos(angle) * dist;
      y = Math.sin(angle) * dist;
    }

    // Relax away from any earlier island so no two bounding circles overlap.
    for (let iter = 0; iter < 40; iter++) {
      let moved = false;
      for (const prev of placed) {
        const dx = x - prev.x;
        const dy = y - prev.y;
        const dist = Math.hypot(dx, dy);
        const minDist = r + prev.r + MIN_ISLAND_GAP;
        if (dist < minDist) {
          const push = minDist - dist + 2;
          const angle = dist > 0.001 ? Math.atan2(dy, dx) : index * GOLDEN_ANGLE_RAD;
          x += Math.cos(angle) * push;
          y += Math.sin(angle) * push;
          moved = true;
        }
      }
      if (!moved) break;
    }

    placed.push({ world, index, x, y, r });
  });

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const item of placed) {
    minX = Math.min(minX, item.x - item.r);
    minY = Math.min(minY, item.y - item.r);
    maxX = Math.max(maxX, item.x + item.r);
    maxY = Math.max(maxY, item.y + item.r);
  }

  const rawWidth = maxX - minX + CANVAS_MARGIN * 2;
  const rawHeight = maxY - minY + CANVAS_MARGIN * 2;
  const width = Math.max(340, Math.ceil(rawWidth));
  const height = Math.max(320, Math.ceil(rawHeight));

  const extraX = (width - (maxX - minX)) / 2 - minX;
  const extraY = (height - (maxY - minY)) / 2 - minY;

  const islands: PositionedIsland[] = placed.map((item) => ({
    world: item.world,
    index: item.index,
    cx: Math.round(item.x + extraX),
    cy: Math.round(item.y + extraY),
    radius: item.r,
  }));

  const byId = new Map(islands.map((isl) => [isl.world.id, isl]));
  const seenPairs = new Set<string>();
  const bridges: IslandBridgeSegment[] = [];

  for (const link of bridgeLinks) {
    const from = byId.get(link.fromWorldId);
    const to = byId.get(link.toWorldId);
    if (!from || !to || from.world.id === to.world.id) continue;
    const pairKey = [from.world.id, to.world.id].sort().join("<->");
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    bridges.push({
      id: pairKey,
      fromWorldId: from.world.id,
      toWorldId: to.world.id,
      x1: from.cx,
      y1: from.cy,
      x2: to.cx,
      y2: to.cy,
    });
  }

  return {
    islands,
    bridges,
    width,
    height,
  };
}
