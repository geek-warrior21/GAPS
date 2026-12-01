import type { GapMapConceptNode, GapMapResponse } from "@gaps/contracts";
import { MISCONCEPTIONS_BY_ID } from "@gaps/content/catalog";
import { STATUS_LABELS, type StatusType } from "@/components/ui/StatusIcon";

export interface GapMapAttemptSummary {
  id: string;
  at: string;
  outcome: string;
  assistanceLevel: number;
  tryNo: number;
  rawAnswer: string;
  misconceptionId?: string | null;
}

export type GlossaryReliability = "missing" | "stale" | "conflicting" | "supported";

/** Maps either GapMap summary reliability or Evidence belief reliability cleanly. */
export function normalizeReliabilityForGlossary(
  reliability: GlossaryReliability | "low" | "medium" | "high",
): GlossaryReliability {
  switch (reliability) {
    case "missing":
    case "stale":
    case "conflicting":
    case "supported":
      return reliability;
    case "low":
    case "medium":
    case "high":
      return "supported";
  }
}

export interface ConceptEvidencePayload {
  conceptId: string;
  status: StatusType;
  reliability: GlossaryReliability;
  ruleMet?: string | null;
  independentN: number;
  independentCorrectN: number;
  attempts: GapMapAttemptSummary[];
  /** E2 practice track (AI-checked), separate from mastery (§A5). */
  practiceStatus?: "unexplored" | "explored" | "practising" | "confident";
  /** D-I4 "Why this status?" line, class or no-class variant, from the server. */
  practiceNotice?: string;
}

export const ALL_STATUSES: readonly StatusType[] = [
  "retained",
  "demonstrated",
  "developing",
  "needs_support",
  "not_assessed",
];

const RELIABILITY_GLOSSARY: Record<
  "missing" | "stale" | "conflicting" | "supported",
  string | null
> = {
  missing: "We need a few more answers to be sure.",
  stale: "It's been a while. A quick check will refresh this.",
  conflicting: "Your answers have been up and down. A couple more will settle it.",
  supported: null,
};

function hasRepeatedMisconceptionInAttempts(attempts: readonly GapMapAttemptSummary[]): boolean {
  const counts = new Map<string, number>();
  for (const att of attempts.slice(-4)) {
    if (att.outcome !== "correct" && att.misconceptionId) {
      const next = (counts.get(att.misconceptionId) ?? 0) + 1;
      if (next >= 2) return true;
      counts.set(att.misconceptionId, next);
    }
  }
  return false;
}

/**
 * Selects student-facing reason and optional reliability glossary sentence strictly
 * from the API's status, ruleMet / recorded misconception annotations, and reliability.
 * Never mentions internal words ("reliability", "evidence", "rule", or raw codes).
 */
export function resolveWhyStatusCopy(input: {
  status: StatusType;
  reliability: ConceptEvidencePayload["reliability"];
  ruleMet?: string | null;
  attempts?: readonly GapMapAttemptSummary[];
}): {
  statusLabel: string;
  heading: string;
  reasonLine: string;
  glossaryLine: string | null;
} {
  const statusLabel = STATUS_LABELS[input.status] ?? STATUS_LABELS.not_assessed;
  const heading = `Why "${statusLabel}"?`;

  let reasonLine: string;
  switch (input.status) {
    case "not_assessed":
      reasonLine = "You haven't tried this one yet.";
      break;
    case "needs_support": {
      const isRepeatedMc =
        input.ruleMet === "repeated_misconception" ||
        (input.ruleMet == null && hasRepeatedMisconceptionInAttempts(input.attempts ?? []));
      reasonLine = isRepeatedMc
        ? "The same tricky idea came up a few times. A little practice will sort it out."
        : "Your last two tries on your own were 'not yet'. Let's practise it together.";
      break;
    }
    case "developing":
      reasonLine =
        "You've started this. A few more right answers on your own, on different questions, will light it up.";
      break;
    case "demonstrated":
      reasonLine = "You got 3 of your last 4 right on your own, on different questions.";
      break;
    case "retained":
      reasonLine = "You still knew it a week later. That's locked in!";
      break;
  }

  return {
    statusLabel,
    heading,
    reasonLine,
    glossaryLine: RELIABILITY_GLOSSARY[input.reliability] ?? null,
  };
}

/** Formats an ISO timestamp into short student-friendly date "22 Nov" in Asia/Kolkata. */
export function formatRecentTryDate(isoAt: string): string {
  const date = new Date(isoAt);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

/** Formats up to 4 most recent tries newest-first for the "Why this status?" sheet. */
export function formatRecentTries(attempts: readonly GapMapAttemptSummary[]): Array<{
  id: string;
  dateLabel: string;
  summaryText: string;
  isGotIt: boolean;
  badgeText: "Got it" | "Not yet";
  assisted: boolean;
  misconceptionTitle: string | null;
}> {
  return [...attempts]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 4)
    .map((attempt) => {
      const isGotIt = attempt.outcome === "correct";
      const mcTitle = attempt.misconceptionId
        ? (MISCONCEPTIONS_BY_ID[attempt.misconceptionId]?.title ?? null)
        : null;

      return {
        id: attempt.id,
        dateLabel: formatRecentTryDate(attempt.at),
        summaryText: `Answered ${attempt.rawAnswer}`,
        isGotIt,
        badgeText: isGotIt ? "Got it" : "Not yet",
        assisted: attempt.assistanceLevel > 0,
        misconceptionTitle: mcTitle,
      };
    });
}

export interface PositionedGraphNode {
  concept: GapMapConceptNode;
  colIdx: number;
  rowIdx: number;
  xCenter: number;
  yCenter: number;
  width: number;
}

export interface GraphEdgeLayout {
  id: string;
  fromId: string;
  toId: string;
  fromStatus: StatusType;
  pathD: string;
}

export interface ConceptGraphLayout {
  width: number;
  height: number;
  columns: Array<{
    id: string;
    title: string;
    xCenter: number;
    colIdx: number;
  }>;
  nodes: PositionedGraphNode[];
  edges: GraphEdgeLayout[];
}

/**
 * Computes generic multi-column SVG + interactive node coordinates from any subject's
 * chapters, concepts (ordered by topoOrder), and prerequisite IDs.
 */
export function computeConceptGraphLayout(data: GapMapResponse): ConceptGraphLayout {
  const sortedChapters = [...data.chapters].sort((a, b) => a.ord - b.ord);
  const colWidth = 340;
  const colGap = 36;
  const sidePad = 24;
  const totalCols = Math.max(1, sortedChapters.length);
  const svgWidth = sidePad * 2 + totalCols * colWidth + (totalCols - 1) * colGap;
  const headerTop = 58;
  const rowPitch = 78;
  const nodeWidth = 264;

  const columns = sortedChapters.map((ch, colIdx) => ({
    id: ch.id,
    title: ch.title,
    colIdx,
    xCenter: sidePad + colIdx * (colWidth + colGap) + colWidth / 2,
  }));

  const nodes: PositionedGraphNode[] = [];
  const nodeById = new Map<string, PositionedGraphNode>();
  let maxRows = 1;

  for (const col of columns) {
    const colConcepts = data.concepts
      .filter((c) => c.chapterId === col.id)
      .sort((a, b) => a.topoOrder - b.topoOrder);
    maxRows = Math.max(maxRows, colConcepts.length);

    const depthById = new Map<string, number>();
    for (const c of colConcepts) {
      const sameColPrereqs = c.prereqIds.filter((pid) =>
        colConcepts.some((candidate) => candidate.id === pid),
      );
      const depth =
        sameColPrereqs.length === 0
          ? 0
          : Math.max(...sameColPrereqs.map((pid) => depthById.get(pid) ?? 0)) + 1;
      depthById.set(c.id, depth);
    }

    colConcepts.forEach((concept, rowIdx) => {
      const depth = depthById.get(concept.id) ?? 0;
      const staggerX = colConcepts.length > 2 ? (depth % 2 === 1 ? 18 : -18) : 0;
      const node: PositionedGraphNode = {
        concept,
        colIdx: col.colIdx,
        rowIdx,
        xCenter: col.xCenter + staggerX,
        yCenter: headerTop + rowIdx * rowPitch + 24,
        width: nodeWidth,
      };
      nodes.push(node);
      nodeById.set(concept.id, node);
    });
  }

  const edges: GraphEdgeLayout[] = [];
  for (const node of nodes) {
    for (const prereqId of node.concept.prereqIds) {
      const fromNode = nodeById.get(prereqId);
      if (!fromNode) continue;

      let pathD: string;
      if (fromNode.colIdx === node.colIdx) {
        // Same-column arc curves gracefully along the side so pills remain unobstructed
        const bowSide = fromNode.rowIdx % 2 === 0 ? -1 : 1;
        const arcOffset = bowSide * Math.min(82, 46 + Math.abs(node.rowIdx - fromNode.rowIdx) * 14);
        const startX = fromNode.xCenter + (bowSide * fromNode.width) / 2;
        const endX = node.xCenter + (bowSide * node.width) / 2;
        const ctrlX = Math.max(12, Math.min(svgWidth - 12, (startX + endX) / 2 + arcOffset));
        pathD = `M ${startX} ${fromNode.yCenter} C ${ctrlX} ${fromNode.yCenter}, ${ctrlX} ${node.yCenter}, ${endX} ${node.yCenter}`;
      } else {
        const goingRight = node.colIdx > fromNode.colIdx;
        const startX = fromNode.xCenter + (goingRight ? fromNode.width / 2 : -fromNode.width / 2);
        const endX = node.xCenter + (goingRight ? -node.width / 2 : node.width / 2);
        const midX = (startX + endX) / 2;
        pathD = `M ${startX} ${fromNode.yCenter} C ${midX} ${fromNode.yCenter}, ${midX} ${node.yCenter}, ${endX} ${node.yCenter}`;
      }

      edges.push({
        id: `${prereqId}->${node.concept.id}`,
        fromId: prereqId,
        toId: node.concept.id,
        fromStatus: fromNode.concept.status,
        pathD,
      });
    }
  }

  return {
    width: svgWidth,
    height: headerTop + maxRows * rowPitch + 28,
    columns,
    nodes,
    edges,
  };
}

/** Returns border token classes for prerequisite nodes when a target skill is selected. */
export function getPrereqStatusBorderClass(status: StatusType): string {
  switch (status) {
    case "retained":
      return "border-green";
    case "demonstrated":
      return "border-primary";
    case "developing":
      return "border-primary-mid";
    case "needs_support":
      return "border-orange";
    case "not_assessed":
    default:
      return "border-grey-dot";
  }
}

export function buildGapMapBlocks(data: GapMapResponse): [
  {
    type: "map.concept_graph";
    data: GapMapResponse;
  },
] {
  return [{ type: "map.concept_graph", data }];
}
