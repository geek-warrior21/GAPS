"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { GapMapConceptNode, WorldMapNodeDto, WorldMapResponse } from "@gaps/contracts";
import { ConceptEvidenceModal } from "@/components/gapmap/GapMap";
import { STATUS_CONFIG, STATUS_LABELS, StatusIcon } from "@/components/ui/StatusIcon";
import { WorldChip } from "./WorldChip";
import { computeConceptMapLayout } from "./concept-map-layout";
import { resolveCategoryTone } from "./world-tokens";
import mapMessages from "@/messages/groups/map.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { map: mapMessages };

export interface ConceptMapProps {
  map: WorldMapResponse;
  onSelectConcept?: (conceptId: string) => void;
  className?: string;
}

const ALL_STATUSES = [
  "not_assessed",
  "needs_support",
  "developing",
  "demonstrated",
  "retained",
] as const;

function mapReliability(r: WorldMapNodeDto["reliability"]): GapMapConceptNode["reliability"] {
  switch (r) {
    case "supported":
      return "high";
    case "stale":
    case "conflicting":
      return "low";
    default:
      return "missing";
  }
}

function toModalNode(node: WorldMapNodeDto): GapMapConceptNode {
  return {
    id: node.id,
    chapterId: node.unitId,
    title: node.title,
    studentTitle: node.studentTitle,
    description: node.description,
    topoOrder: node.topoOrder,
    status: node.status,
    reliability: mapReliability(node.reliability),
    independentN: node.independentN,
    independentCorrectN: node.independentCorrectN,
    prereqIds: node.prereqIds,
  };
}

const PRACTICE_LABELS = {
  explored: messages.map.practiceExplored,
  practising: messages.map.practicePractising,
  confident: messages.map.practiceConfident,
} as const;

/**
 * Practice states (E2, AI-checked) are drawn distinctly from mastery states (§A5, §A20.9): a node
 * shows its practice state only while it has no mastery evidence of its own. Once E1 exists (a
 * trusted AI-made item, or curated work) it shows its normal state (§A20.14, E1.5).
 */
function practiceStateOf(node: WorldMapNodeDto): keyof typeof PRACTICE_LABELS | null {
  const p = node.practiceStatus;
  if (!p || p === "unexplored") return null;
  if (node.status !== "not_assessed") return null;
  return p;
}

/**
 * Status line for a node: "Let's refresh this" for a concept that fell from mastery (SPEC §9),
 * else the mastery label, or the practice label with the "AI-checked" mark.
 */
function NodeStatusLine({ node, className }: { node: WorldMapNodeDto; className: string }) {
  if (node.refresh) {
    return (
      <span className={className} data-testid="concept-refresh">
        {messages.map.refreshThis}
      </span>
    );
  }
  const practice = practiceStateOf(node);
  if (!practice) return <span className={className}>{STATUS_LABELS[node.status]}</span>;
  return (
    <span className={`${className} inline-flex items-center gap-1`} data-testid="practice-state">
      {PRACTICE_LABELS[practice]} ·
      <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <path
          d="M2.5 6.5 5 9l4.5-5.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {messages.map.aiChecked}
    </span>
  );
}

function nodeSurfaceClass(node: WorldMapNodeDto): string {
  const baseBorder = node.isBridge ? "border-dashed border-2" : "border";
  // Practice states: an outline only, never the filled mastery colours.
  if (practiceStateOf(node)) return "bg-surface border-2 border-primary";
  switch (node.status) {
    case "retained":
    case "demonstrated":
      return `bg-green-soft/60 ${baseBorder} border-green-line`;
    case "developing":
      return `bg-sky/55 ${baseBorder} border-sky-lip`;
    case "needs_support":
      return `bg-orange-soft/75 ${baseBorder} border-feedback-line`;
    default:
      return `bg-surface ${baseBorder} border-line`;
  }
}

/**
 * Interactive DAG concept map supporting any number of units (1..N+) and
 * cross-world bridge prerequisites. Zero subject or concept literals inside.
 */
export function ConceptMap({ map, onSelectConcept, className = "" }: ConceptMapProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const layout = useMemo(() => computeConceptMapLayout(map), [map]);
  const tone = resolveCategoryTone(map.colour);
  const hasBridges = useMemo(() => map.nodes.some((n) => n.isBridge), [map.nodes]);
  const hasPracticeStates = useMemo(
    () => map.nodes.some((n) => practiceStateOf(n) !== null),
    [map.nodes],
  );

  const modalNodes = useMemo(() => map.nodes.map(toModalNode), [map.nodes]);
  const selectedRawNode = useMemo(
    () => (selectedId ? (map.nodes.find((n) => n.id === selectedId) ?? null) : null),
    [map.nodes, selectedId],
  );
  const selectedModalNode = useMemo(
    () => (selectedRawNode ? toModalNode(selectedRawNode) : null),
    [selectedRawNode],
  );

  const nodeTitleById = useMemo(
    () => new Map(map.nodes.map((n) => [n.id, n.studentTitle])),
    [map.nodes],
  );

  const openNode = (node: WorldMapNodeDto, button: HTMLButtonElement | null) => {
    lastTriggerRef.current = button;
    setSelectedId(node.id);
  };

  return (
    <section
      data-testid="world-concept-map"
      aria-label={`${map.title} concept map`}
      className={`space-y-4 ${className}`}
    >
      {/* Mobile stacked view */}
      <div className="md:hidden space-y-4">
        {layout.columns.map((col) => (
          <div
            key={col.id}
            className="bg-surface border border-line rounded-[var(--radius-lg)] p-4 space-y-2.5"
          >
            <h3
              className={`font-body text-[14px] font-bold ${
                col.isBridgeGroup ? "text-muted" : tone.text
              }`}
            >
              {col.title}
            </h3>
            <ul className="space-y-2.5">
              {col.nodes.map((node) => (
                <li key={node.id}>
                  <button
                    ref={(el) => {
                      triggerRefs.current[`mobile-${node.id}`] = el;
                    }}
                    type="button"
                    data-testid={`concept-node-${node.id}`}
                    data-bridge={node.isBridge ? "true" : "false"}
                    onClick={(e) => openNode(node, e.currentTarget)}
                    className={`w-full min-h-[48px] text-left rounded-[var(--radius-md)] p-3 flex items-start gap-2.5 transition-shadow hover:shadow-xs ui-focus-ring cursor-pointer ${nodeSurfaceClass(
                      node,
                    )}`}
                  >
                    <span className="pt-0.5 shrink-0">
                      <StatusIcon status={node.status} size={18} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block font-body text-[15px] font-semibold text-ink leading-snug">
                        {node.studentTitle}
                      </span>
                      <span className="block font-body text-[12px] text-muted">
                        <NodeStatusLine node={node} className="" />
                        {node.prereqIds.length > 0 && !node.isBridge
                          ? ` · Builds on ${node.prereqIds
                              .map((pid) => nodeTitleById.get(pid))
                              .filter(Boolean)
                              .slice(0, 2)
                              .join(", ")}`
                          : ""}
                      </span>
                      {node.isBridge && node.bridgeWorldTitle && (
                        <WorldChip
                          title={node.bridgeWorldTitle}
                          icon="bridge"
                          colour="primary-mid"
                          size="sm"
                        />
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Desktop horizontal DAG */}
      <div className="hidden md:block bg-surface border border-line rounded-[var(--radius-lg)] overflow-x-auto">
        <div
          className="relative"
          style={{
            width: layout.width,
            height: layout.height,
            minWidth: "100%",
          }}
        >
          {/* Unit headers */}
          {layout.columns.map((col) => (
            <div
              key={col.id}
              style={{ left: col.x, top: 14, width: 208 }}
              className="absolute flex items-center gap-1.5"
            >
              <span
                className={`font-body text-[13px] font-bold truncate ${
                  col.isBridgeGroup ? "text-muted" : tone.text
                }`}
                title={col.title}
              >
                {col.title}
              </span>
            </div>
          ))}

          {/* Prerequisite Bezier edges */}
          <svg
            aria-hidden="true"
            width={layout.width}
            height={layout.height}
            className="absolute inset-0 pointer-events-none"
          >
            {layout.edges.map((edge) => (
              <path
                key={edge.id}
                d={edge.d}
                fill="none"
                stroke={edge.isBridgeEdge ? "var(--primary-mid)" : "var(--border-ink)"}
                strokeWidth={edge.isBridgeEdge ? 2 : 1.75}
                strokeDasharray={edge.isBridgeEdge ? "5 5" : undefined}
                strokeOpacity={0.75}
              />
            ))}
          </svg>

          {/* Concept nodes */}
          {Object.values(layout.positionedNodes).map((pos) => {
            const { node } = pos;
            return (
              <button
                key={node.id}
                ref={(el) => {
                  triggerRefs.current[`desktop-${node.id}`] = el;
                }}
                type="button"
                data-testid={`concept-node-${node.id}`}
                data-bridge={node.isBridge ? "true" : "false"}
                onClick={(e) => openNode(node, e.currentTarget)}
                style={{
                  left: pos.x,
                  top: pos.y,
                  width: pos.width,
                  minHeight: pos.height,
                }}
                className={`absolute rounded-[var(--radius-md)] p-2.5 text-left flex flex-col justify-between gap-1.5 transition-shadow hover:shadow-sm ui-focus-ring cursor-pointer ${nodeSurfaceClass(
                  node,
                )}`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span className="pt-0.5 shrink-0">
                    <StatusIcon status={node.status} size={18} aria-hidden />
                  </span>
                  <span className="font-body text-[14px] font-semibold text-ink leading-snug line-clamp-2">
                    {node.studentTitle}
                  </span>
                </div>

                {node.isBridge && node.bridgeWorldTitle ? (
                  <WorldChip
                    title={node.bridgeWorldTitle}
                    icon="bridge"
                    colour="primary-mid"
                    size="sm"
                  />
                ) : (
                  <NodeStatusLine
                    node={node}
                    className="font-body text-[11px] font-medium text-muted truncate"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] font-body text-muted">
        {ALL_STATUSES.map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <StatusIcon status={status} size={14} aria-hidden />
            <span>{STATUS_CONFIG[status].label}</span>
          </span>
        ))}
        {hasPracticeStates && (
          <span className="inline-flex items-center gap-1.5" data-testid="legend-ai-checked">
            <span
              className="inline-block h-3 w-4 rounded-[3px] border-2 border-primary bg-surface"
              aria-hidden="true"
            />
            <span>{messages.map.aiChecked}</span>
          </span>
        )}
        {hasBridges && (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-4 h-3 rounded-[4px] border-2 border-dashed border-primary-mid inline-block"
              aria-hidden="true"
            />
            <span>Connected skill from another world</span>
          </span>
        )}
      </div>

      <ConceptEvidenceModal
        concept={selectedModalNode}
        concepts={modalNodes}
        onClose={() => setSelectedId(null)}
        onSwitchConceptId={(nextId) => setSelectedId(nextId)}
        onSelectConcept={selectedRawNode?.isBridge ? undefined : onSelectConcept}
        onCloseAutoFocus={(event) => {
          if (lastTriggerRef.current) {
            event.preventDefault();
            lastTriggerRef.current.focus();
          }
        }}
        topSlot={
          selectedRawNode?.isBridge && selectedRawNode.bridgeWorldTitle ? (
            <div className="bg-sky/50 border border-sky-lip rounded-[var(--radius-md)] p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <p className="font-body text-[13px] font-bold text-primary-deep">
                  Connected skill from another world
                </p>
                <WorldChip
                  title={selectedRawNode.bridgeWorldTitle}
                  icon="bridge"
                  colour="primary-mid"
                />
              </div>
              {selectedRawNode.bridgeWorldId && (
                <Link
                  href={`/worlds/${encodeURIComponent(selectedRawNode.bridgeWorldId)}`}
                  prefetch={false}
                  className="min-h-[44px] inline-flex items-center px-3 rounded-[var(--radius-md)] bg-surface border border-sky-lip font-body text-[13px] font-bold text-primary-deep hover:bg-primary-soft ui-focus-ring"
                >
                  Open world
                </Link>
              )}
            </div>
          ) : undefined
        }
      />
    </section>
  );
}
