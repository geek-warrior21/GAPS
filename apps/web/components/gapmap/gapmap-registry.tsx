"use client";

import React from "react";
import type { GapMapConceptNode, GapMapResponse } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { StatusChip, StatusIcon, type StatusType } from "@/components/ui/StatusIcon";
import {
  ALL_STATUSES,
  type ConceptEvidencePayload,
  computeConceptGraphLayout,
  formatRecentTries,
  getPrereqStatusBorderClass,
  normalizeReliabilityForGlossary,
  resolveWhyStatusCopy,
} from "./gapmap-helpers";

export interface ConceptGraphBlockProps {
  data: GapMapResponse;
  selectedConceptId: string | null;
  onSelectConcept: (concept: GapMapConceptNode) => void;
  setNodeButtonRef: (conceptId: string, el: HTMLButtonElement | null) => void;
}

/** Registered element `status.chip` forwarding directly to design system StatusChip. */
export function StatusChipElement({
  status,
  size = 18,
  label,
  className = "",
}: {
  status: StatusType;
  size?: number;
  label?: string;
  className?: string;
}) {
  return <StatusChip status={status} size={size} label={label} className={className} />;
}

/** Horizontal scrollable legend row of all 5 GapMap status chips. */
export function GapMapLegendRow() {
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label="GapMap status legend"
      className="flex items-center gap-2 overflow-x-auto py-1.5 rounded-[var(--radius-md)] ui-focus-ring"
    >
      {ALL_STATUSES.map((status) => (
        <StatusChipElement key={status} status={status} size={18} className="shrink-0" />
      ))}
    </div>
  );
}

/**
 * Registered element `map.concept_graph`: renders any subject's prerequisite concept DAG.
 * - Mobile (<768px): wrapping chapter pills without edge lines.
 * - Desktop (>=768px): SVG chapter columns + topological Bezier curves + highlighted focus state.
 */
export function ConceptGraphElement({
  data,
  selectedConceptId,
  onSelectConcept,
  setNodeButtonRef,
}: ConceptGraphBlockProps) {
  const layout = React.useMemo(() => computeConceptGraphLayout(data), [data]);
  const selectedNode = React.useMemo(
    () => data.concepts.find((c) => c.id === selectedConceptId) ?? null,
    [data.concepts, selectedConceptId],
  );
  const selectedPrereqs = React.useMemo(
    () => new Set(selectedNode?.prereqIds ?? []),
    [selectedNode],
  );

  const chaptersOrdered = React.useMemo(
    () => [...data.chapters].sort((a, b) => a.ord - b.ord),
    [data.chapters],
  );

  const getNodeStyleClasses = (concept: GapMapConceptNode, isMobile: boolean) => {
    const isSelected = selectedNode?.id === concept.id;
    const isPrereq = selectedPrereqs.has(concept.id);
    const hasSelection = Boolean(selectedNode);

    if (isSelected) {
      return `${
        isMobile ? "min-h-[48px] rounded-[24px] px-3.5" : "h-[48px] rounded-[24px] px-3.5"
      } bg-surface border-[3px] border-ink shadow-[0_0_0_5px_var(--honey-soft)] text-[16px] font-semibold text-ink opacity-100 z-20`;
    }
    if (isPrereq) {
      return `${
        isMobile ? "min-h-[44px] rounded-[22px] px-3" : "h-[44px] rounded-[22px] px-3"
      } bg-surface border-2 ${getPrereqStatusBorderClass(concept.status)} text-[14px] font-semibold text-ink opacity-100 z-10`;
    }
    return `${
      isMobile ? "min-h-[44px] rounded-[22px] px-3" : "h-[44px] rounded-[22px] px-3"
    } bg-surface border-2 border-line text-[14px] font-semibold text-ink ${
      hasSelection ? "opacity-50" : "opacity-100"
    }`;
  };

  return (
    <div className="bg-surface paper-on-white rounded-[var(--radius-lg)] border border-line p-4 md:p-6">
      {/* Mobile (<768px): stacked chapters + wrapping pills, no edge lines */}
      <div className="md:hidden space-y-5">
        {chaptersOrdered.map((chapter) => {
          const concepts = data.concepts
            .filter((c) => c.chapterId === chapter.id)
            .sort((a, b) => a.topoOrder - b.topoOrder);

          return (
            <section key={chapter.id} aria-labelledby={`gapmap-ch-mobile-${chapter.id}`}>
              <h2
                id={`gapmap-ch-mobile-${chapter.id}`}
                className="font-body text-[13px] font-semibold text-muted mb-2.5"
              >
                {chapter.title}
              </h2>
              <div className="flex flex-wrap gap-2.5">
                {concepts.map((concept) => {
                  const isSelected = selectedNode?.id === concept.id;
                  return (
                    <button
                      key={concept.id}
                      ref={(el) => setNodeButtonRef(`mobile:${concept.id}`, el)}
                      type="button"
                      aria-pressed={isSelected}
                      data-testid={`gapmap-node-${concept.id}`}
                      onClick={() => onSelectConcept(concept)}
                      className={`inline-flex items-center gap-2 transition-[opacity,border-color,box-shadow] cursor-pointer ui-focus-ring ${getNodeStyleClasses(
                        concept,
                        true,
                      )}`}
                    >
                      <StatusIcon status={concept.status} size={20} aria-hidden />
                      <span>{concept.studentTitle}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Desktop (>=768px): proportional SVG DAG canvas + real accessible button nodes */}
      <div className="hidden md:block overflow-x-auto">
        <div
          className="relative mx-auto"
          style={{ width: `${layout.width}px`, height: `${layout.height}px` }}
        >
          {/* SVG prerequisite curves layer */}
          <svg
            width={layout.width}
            height={layout.height}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            fill="none"
            className="pointer-events-none absolute inset-0"
            aria-hidden="true"
          >
            {layout.edges.map((edge) => {
              const isHighlighted = selectedNode !== null && edge.toId === selectedNode.id;
              const isPrereqWeak =
                edge.fromStatus === "developing" ||
                edge.fromStatus === "needs_support" ||
                edge.fromStatus === "not_assessed";

              const stroke = isHighlighted
                ? isPrereqWeak
                  ? "var(--primary-mid)"
                  : "var(--primary)"
                : "var(--line)";
              const strokeWidth = isHighlighted ? 2.5 : 2;
              const strokeDasharray = isHighlighted && isPrereqWeak ? "6 4" : undefined;
              const opacity = selectedNode && !isHighlighted ? 0.5 : 1;

              return (
                <path
                  key={edge.id}
                  d={edge.pathD}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={strokeDasharray}
                  opacity={opacity}
                  strokeLinecap="round"
                />
              );
            })}
          </svg>

          {/* Column titles */}
          {layout.columns.map((col) => (
            <h2
              key={col.id}
              style={{
                left: `${col.xCenter - 150}px`,
                top: "12px",
                width: "300px",
              }}
              className="absolute text-center font-body text-[14px] font-semibold text-muted"
            >
              {col.title}
            </h2>
          ))}

          {/* Interactive nodes ordered by topoOrder */}
          {layout.nodes.map((node) => {
            const isSelected = selectedNode?.id === node.concept.id;
            const halfH = isSelected ? 24 : 22;
            return (
              <button
                key={node.concept.id}
                ref={(el) => setNodeButtonRef(`desktop:${node.concept.id}`, el)}
                type="button"
                aria-pressed={isSelected}
                data-testid={`gapmap-desktop-node-${node.concept.id}`}
                onClick={() => onSelectConcept(node.concept)}
                style={{
                  left: `${node.xCenter - node.width / 2}px`,
                  top: `${node.yCenter - halfH}px`,
                  width: `${node.width}px`,
                }}
                className={`absolute inline-flex items-center gap-2 text-left transition-[opacity,border-color,box-shadow] cursor-pointer ui-focus-ring ${getNodeStyleClasses(
                  node.concept,
                  false,
                )}`}
              >
                <StatusIcon status={node.concept.status} size={20} aria-hidden />
                <span className="truncate">{node.concept.studentTitle}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export interface WhyStatusBlockProps {
  concept: GapMapConceptNode;
  allConcepts: GapMapConceptNode[];
  evidence: ConceptEvidencePayload | null;
  isLoadingEvidence: boolean;
  onSelectConceptId: (conceptId: string) => void;
}

/**
 * Registered element `map.why_status`: renders student-safe reason box, up to 4
 * recent tries newest-first, and interactive prerequisite chips.
 */
export function WhyStatusElement({
  concept,
  allConcepts,
  evidence,
  isLoadingEvidence,
  onSelectConceptId,
}: WhyStatusBlockProps) {
  const effectiveStatus = evidence?.status ?? concept.status;
  const effectiveReliability = normalizeReliabilityForGlossary(
    evidence?.reliability ?? concept.reliability,
  );
  const reasonCopy = resolveWhyStatusCopy({
    status: effectiveStatus,
    reliability: effectiveReliability,
    ruleMet: evidence?.ruleMet,
    attempts: evidence?.attempts,
  });

  const recentTries = React.useMemo(
    () => formatRecentTries(evidence?.attempts ?? []),
    [evidence?.attempts],
  );

  const prereqNodes = React.useMemo(
    () =>
      concept.prereqIds
        .map((id) => allConcepts.find((c) => c.id === id))
        .filter((node): node is GapMapConceptNode => Boolean(node)),
    [allConcepts, concept.prereqIds],
  );

  return (
    <div className="space-y-5">
      {/* --primary-soft explanation box */}
      <section className="rounded-[16px] bg-primary-soft p-4 space-y-1.5">
        <h3 className="font-body font-bold text-[16px] text-ink">{reasonCopy.heading}</h3>
        <p className="font-body text-[15px] leading-[1.45] text-text">{reasonCopy.reasonLine}</p>
        {reasonCopy.glossaryLine ? (
          <p className="font-body text-[14px] leading-[1.45] text-primary-deep pt-1">
            {reasonCopy.glossaryLine}
          </p>
        ) : null}
      </section>

      {/* Your recent tries */}
      <section aria-labelledby="why-status-tries-heading">
        <h4
          id="why-status-tries-heading"
          className="font-body text-[14px] font-semibold text-muted mb-2"
        >
          Your recent tries
        </h4>

        {isLoadingEvidence ? (
          <p className="font-body text-[14px] text-muted py-2">Loading your recent tries…</p>
        ) : recentTries.length === 0 ? (
          <p className="font-body text-[14px] text-muted py-2">No tries yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--grid-card)]">
            {recentTries.map((item) => (
              <li
                key={item.id}
                className="min-h-[44px] py-2.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-[52px] shrink-0 font-body tabular-nums text-[13px] text-muted pt-0.5">
                    {item.dateLabel}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-body text-[15px] leading-snug text-ink">
                      {item.summaryText}
                    </p>
                    {item.assisted ? (
                      <p className="font-body text-[13px] text-muted">with help</p>
                    ) : null}
                    {item.misconceptionTitle ? (
                      <p className="font-body text-[13px] text-orange-ink leading-snug">
                        {item.misconceptionTitle}
                      </p>
                    ) : null}
                  </div>
                </div>

                <span
                  className={`shrink-0 rounded-[var(--radius-xs)] px-2.5 py-1 font-body text-[13px] font-semibold leading-none ${
                    item.isGotIt ? "bg-green-soft text-green-ink" : "bg-orange-soft text-orange-ink"
                  }`}
                >
                  {item.badgeText}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Builds on */}
      {prereqNodes.length > 0 ? (
        <section aria-labelledby="why-status-builds-on-heading">
          <h4
            id="why-status-builds-on-heading"
            className="font-body text-[14px] font-semibold text-muted mb-2"
          >
            Builds on
          </h4>
          <div className="flex flex-wrap gap-2">
            {prereqNodes.map((prereq) => (
              <button
                key={prereq.id}
                type="button"
                onClick={() => onSelectConceptId(prereq.id)}
                className="ui-focus-ring rounded-[var(--radius-xs)] cursor-pointer text-left"
              >
                <StatusChipElement status={prereq.status} size={16} label={prereq.studentTitle} />
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** Pinned bottom CTA inside the GapMap Sheet. */
export function WhyStatusFooterButton({
  status,
  onClick,
}: {
  status: StatusType;
  onClick: () => void;
}) {
  return (
    <Button variant="primary" size="lg" className="w-full" onClick={onClick}>
      {status === "not_assessed" ? "Try this" : "Practice this"}
    </Button>
  );
}

export const GAPMAP_ELEMENT_REGISTRY = {
  "map.concept_graph": ConceptGraphElement,
  "map.why_status": WhyStatusElement,
  "status.chip": StatusChipElement,
} as const;
