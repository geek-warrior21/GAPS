import type { WorldMapNodeDto, WorldMapResponse } from "@gaps/contracts";

export const NODE_WIDTH = 208;
export const NODE_HEIGHT = 96;
export const COL_GAP = 56;
export const ROW_GAP = 22;
export const CANVAS_PAD_X = 20;
export const CANVAS_PAD_TOP = 54;
export const CANVAS_PAD_BOTTOM = 24;

export interface ConceptMapColumn {
  readonly id: string;
  readonly title: string;
  readonly isBridgeGroup: boolean;
  readonly x: number;
  readonly nodes: WorldMapNodeDto[];
}

export interface ConceptMapPositionedNode {
  readonly node: WorldMapNodeDto;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ConceptMapEdgePath {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly d: string;
  readonly isBridgeEdge: boolean;
}

export interface ConceptMapLayout {
  readonly columns: ConceptMapColumn[];
  readonly positionedNodes: Record<string, ConceptMapPositionedNode>;
  readonly edges: ConceptMapEdgePath[];
  readonly width: number;
  readonly height: number;
}

function buildColumns(map: WorldMapResponse): Array<{
  id: string;
  title: string;
  isBridgeGroup: boolean;
  nodes: WorldMapNodeDto[];
}> {
  const sortedUnits = [...map.units].sort(
    (a, b) => a.ord - b.ord || a.title.localeCompare(b.title),
  );
  const unitIds = new Set(sortedUnits.map((u) => u.id));

  const bridgeNodes: WorldMapNodeDto[] = [];
  const byUnit = new Map<string, WorldMapNodeDto[]>();
  const orphanNodes: WorldMapNodeDto[] = [];

  for (const unit of sortedUnits) {
    byUnit.set(unit.id, []);
  }

  for (const node of map.nodes) {
    if (node.isBridge || !unitIds.has(node.unitId)) {
      bridgeNodes.push(node);
    } else {
      const bucket = byUnit.get(node.unitId);
      if (bucket) bucket.push(node);
      else orphanNodes.push(node);
    }
  }

  const sortNodes = (list: WorldMapNodeDto[]) =>
    [...list].sort((a, b) => a.topoOrder - b.topoOrder || a.id.localeCompare(b.id));

  const columns: Array<{
    id: string;
    title: string;
    isBridgeGroup: boolean;
    nodes: WorldMapNodeDto[];
  }> = [];

  if (bridgeNodes.length > 0) {
    columns.push({
      id: "__bridge__",
      title: "From other worlds",
      isBridgeGroup: true,
      nodes: sortNodes(bridgeNodes),
    });
  }

  for (const unit of sortedUnits) {
    const unitNodes = sortNodes(byUnit.get(unit.id) ?? []);
    if (unitNodes.length > 0 || sortedUnits.length === 1) {
      columns.push({
        id: unit.id,
        title: unit.title,
        isBridgeGroup: false,
        nodes: unitNodes,
      });
    }
  }

  if (orphanNodes.length > 0) {
    columns.push({
      id: "__other__",
      title: "More skills",
      isBridgeGroup: false,
      nodes: sortNodes(orphanNodes),
    });
  }

  return columns;
}

/**
 * Computes a deterministic, arbitrary-unit-count DAG layout for any WorldMapResponse.
 * Works cleanly for 1 unit, 3 units, 9+ units, and bridge prerequisite columns.
 */
export function computeConceptMapLayout(map: WorldMapResponse): ConceptMapLayout {
  const rawColumns = buildColumns(map);
  const positionedNodes: Record<string, ConceptMapPositionedNode> = {};

  let maxRows = 1;
  const columns: ConceptMapColumn[] = rawColumns.map((col, colIndex) => {
    const x = CANVAS_PAD_X + colIndex * (NODE_WIDTH + COL_GAP);
    maxRows = Math.max(maxRows, col.nodes.length);

    col.nodes.forEach((node, rowIndex) => {
      const y = CANVAS_PAD_TOP + rowIndex * (NODE_HEIGHT + ROW_GAP);
      positionedNodes[node.id] = {
        node,
        x,
        y,
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
      };
    });

    return {
      ...col,
      x,
    };
  });

  const width =
    columns.length > 0
      ? CANVAS_PAD_X * 2 + columns.length * NODE_WIDTH + Math.max(0, columns.length - 1) * COL_GAP
      : 320;
  const height =
    CANVAS_PAD_TOP + maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP + CANVAS_PAD_BOTTOM;

  const edges: ConceptMapEdgePath[] = [];
  for (const edge of map.edges) {
    const fromPos = positionedNodes[edge.prereqId];
    const toPos = positionedNodes[edge.conceptId];
    if (!fromPos || !toPos) continue;

    const isSameCol = Math.abs(fromPos.x - toPos.x) < 4;
    let d: string;
    if (isSameCol) {
      const startX = fromPos.x + fromPos.width - 10;
      const startY = fromPos.y + fromPos.height / 2;
      const endX = toPos.x + toPos.width - 10;
      const endY = toPos.y + toPos.height / 2;
      const curveOut = startX + 26;
      d = `M ${startX} ${startY} C ${curveOut} ${startY}, ${curveOut} ${endY}, ${endX} ${endY}`;
    } else {
      const forward = fromPos.x < toPos.x;
      const startX = forward ? fromPos.x + fromPos.width : fromPos.x;
      const startY = fromPos.y + fromPos.height / 2;
      const endX = forward ? toPos.x : toPos.x + toPos.width;
      const endY = toPos.y + toPos.height / 2;
      const midX = (startX + endX) / 2;
      d = `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`;
    }

    edges.push({
      id: `${edge.prereqId}->${edge.conceptId}`,
      fromId: edge.prereqId,
      toId: edge.conceptId,
      d,
      isBridgeEdge: fromPos.node.isBridge || toPos.node.isBridge,
    });
  }

  return {
    columns,
    positionedNodes,
    edges,
    width,
    height,
  };
}
