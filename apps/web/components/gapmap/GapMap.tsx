"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GapMapConceptNode, GapMapResponse } from "@gaps/contracts";
import { Mascot } from "@/components/ui/Mascot";
import { Sheet } from "@/components/ui/Sheet";
import { STATUS_LABELS, StatusIcon } from "@/components/ui/StatusIcon";
import { type ConceptEvidencePayload } from "./gapmap-helpers";
import mapMessages from "@/messages/groups/map.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { map: mapMessages };

const PRACTICE_LABEL = {
  explored: messages.map.practiceExplored,
  practising: messages.map.practicePractising,
  confident: messages.map.practiceConfident,
} as const;
import {
  ConceptGraphElement,
  GapMapLegendRow,
  WhyStatusElement,
  WhyStatusFooterButton,
} from "./GapMapViews";

interface GapMapProps {
  data: GapMapResponse;
  onSelectConcept?: (conceptId: string) => void;
  className?: string;
}

function useConceptEvidence(conceptId: string | null) {
  const [cache, setCache] = useState<Record<string, ConceptEvidencePayload>>({});
  const [settledIds, setSettledIds] = useState<Record<string, true>>({});

  useEffect(() => {
    if (!conceptId || cache[conceptId] || settledIds[conceptId]) return;
    let active = true;

    fetch(`/api/v1/gapmap/${encodeURIComponent(conceptId)}/evidence`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: ConceptEvidencePayload | null) => {
        if (active && payload) {
          setCache((prev) => ({ ...prev, [conceptId]: payload }));
        }
      })
      .catch(() => {
        // Fallback smoothly to summary node status/reliability when offline
      })
      .finally(() => {
        if (active) {
          setSettledIds((prev) => (prev[conceptId] ? prev : { ...prev, [conceptId]: true }));
        }
      });

    return () => {
      active = false;
    };
  }, [conceptId, cache, settledIds]);

  return {
    evidence: conceptId ? (cache[conceptId] ?? null) : null,
    isLoadingEvidence: Boolean(conceptId && !cache[conceptId] && !settledIds[conceptId]),
  };
}

/**
 * Interactive GapMap screen element hosting the 5-status legend, optional all-grey
 * onboarding prompt, responsive `map.concept_graph`, and Radix `Sheet` details.
 */
export function GapMap({ data, onSelectConcept, className = "" }: GapMapProps) {
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const nodeButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const restoreFocusTargetRef = useRef<string | null>(null);

  const setNodeButtonRef = useCallback((key: string, el: HTMLButtonElement | null) => {
    if (el) {
      nodeButtonRefs.current.set(key, el);
    } else {
      nodeButtonRefs.current.delete(key);
    }
  }, []);

  const selectedNode = useMemo(
    () => data.concepts.find((c) => c.id === selectedConceptId) ?? null,
    [data.concepts, selectedConceptId],
  );

  const { evidence, isLoadingEvidence } = useConceptEvidence(selectedNode?.id ?? null);

  const isAllGrey = useMemo(
    () => data.concepts.length > 0 && data.concepts.every((c) => c.status === "not_assessed"),
    [data.concepts],
  );

  const handleOpenNode = (concept: GapMapConceptNode) => {
    restoreFocusTargetRef.current = concept.id;
    setSelectedConceptId(concept.id);
  };

  const handleSwitchInSheet = (nextConceptId: string) => {
    restoreFocusTargetRef.current = nextConceptId;
    setSelectedConceptId(nextConceptId);
  };

  const handleCloseAutoFocus = (event: Event) => {
    const targetId = restoreFocusTargetRef.current;
    if (!targetId) return;
    const isDesktop =
      typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;
    const preferredKey = `${isDesktop ? "desktop" : "mobile"}:${targetId}`;
    const btn = nodeButtonRefs.current.get(preferredKey);
    if (btn) {
      event.preventDefault();
      btn.focus();
      requestAnimationFrame(() => btn.focus());
    }
  };

  return (
    <div className={`space-y-4 ${className}`}>
      {isAllGrey ? (
        <div
          className="rounded-[var(--radius-lg)] bg-sky border border-sky-lip/80 px-4 py-3.5 flex items-center gap-3.5"
          data-testid="gapmap-all-grey-banner"
        >
          <Mascot mood="happy" size={44} />
          <p className="font-body text-[15px] font-semibold text-ink">
            Every dot is a place to explore. Start anywhere!
          </p>
        </div>
      ) : null}

      <GapMapLegendRow />

      <ConceptGraphElement
        data={data}
        selectedConceptId={selectedNode?.id ?? null}
        onSelectConcept={handleOpenNode}
        setNodeButtonRef={setNodeButtonRef}
      />

      <ConceptEvidenceModal
        concept={selectedNode}
        concepts={data.concepts}
        evidenceOverride={evidence}
        isLoadingOverride={isLoadingEvidence}
        onClose={() => setSelectedConceptId(null)}
        onSelectConcept={onSelectConcept}
        onSwitchConceptId={handleSwitchInSheet}
        onCloseAutoFocus={handleCloseAutoFocus}
      />
    </div>
  );
}

export interface ConceptEvidenceModalProps {
  concept: GapMapConceptNode | null;
  concepts: GapMapConceptNode[];
  onClose: () => void;
  onSelectConcept?: (conceptId: string) => void;
  onSwitchConceptId?: (conceptId: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
  evidenceOverride?: ConceptEvidencePayload | null;
  isLoadingOverride?: boolean;
  topSlot?: React.ReactNode;
}

/**
 * Shared accessible Sheet used by both GapMap and ConceptMap. Keeps Dialog.Root
 * mounted so Radix runs `onCloseAutoFocus` and restores focus cleanly on Escape.
 */
export function ConceptEvidenceModal({
  concept,
  concepts,
  onClose,
  onSelectConcept,
  onSwitchConceptId,
  onCloseAutoFocus,
  evidenceOverride,
  isLoadingOverride,
  topSlot,
}: ConceptEvidenceModalProps) {
  const [switchedNode, setSwitchedNode] = useState<{
    baseId: string;
    node: GapMapConceptNode;
  } | null>(null);

  const activeConcept =
    concept && onSwitchConceptId
      ? concept
      : concept && switchedNode?.baseId === concept.id
        ? switchedNode.node
        : concept;
  const { evidence: fetchedEvidence, isLoadingEvidence: fetchedLoading } = useConceptEvidence(
    evidenceOverride !== undefined || !activeConcept ? null : activeConcept.id,
  );

  const evidence = evidenceOverride !== undefined ? evidenceOverride : fetchedEvidence;
  const isLoading = isLoadingOverride !== undefined ? isLoadingOverride : fetchedLoading;
  const effectiveStatus = evidence?.status ?? activeConcept?.status ?? "not_assessed";
  const statusLabel = STATUS_LABELS[effectiveStatus] ?? STATUS_LABELS.not_assessed;

  const handleSelectConceptId = (nextId: string) => {
    if (!activeConcept) return;
    if (onSwitchConceptId) {
      onSwitchConceptId(nextId);
      return;
    }
    const nextNode = concepts.find((c) => c.id === nextId);
    if (nextNode) setSwitchedNode({ baseId: activeConcept.id, node: nextNode });
  };

  return (
    <Sheet
      open={Boolean(activeConcept)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={activeConcept?.studentTitle ?? ""}
      headerMeta={
        activeConcept ? (
          <div className="inline-flex items-center gap-2 font-body text-[14px] font-semibold text-text">
            <StatusIcon status={effectiveStatus} size={18} aria-hidden />
            <span>{statusLabel}</span>
          </div>
        ) : undefined
      }
      footer={
        activeConcept && onSelectConcept ? (
          <WhyStatusFooterButton
            status={effectiveStatus}
            onClick={() => {
              const id = activeConcept.id;
              onClose();
              onSelectConcept(id);
            }}
          />
        ) : undefined
      }
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {activeConcept ? (
        <div className="space-y-4">
          {topSlot}
          {evidence?.practiceStatus &&
          evidence.practiceStatus !== "unexplored" &&
          evidence.status === "not_assessed" ? (
            <section
              className="rounded-[var(--radius-md)] border-2 border-primary bg-surface p-3 space-y-1"
              data-testid="practice-why-status"
            >
              <h3 className="font-body text-[14px] font-bold text-ink">
                {messages.map.whyThisStatus}
              </h3>
              <p className="font-body text-[13px] font-semibold text-ink">
                {PRACTICE_LABEL[evidence.practiceStatus]} · {messages.map.aiChecked}
              </p>
              {evidence.practiceNotice ? (
                <p className="font-body text-[13px] text-muted">{evidence.practiceNotice}</p>
              ) : null}
            </section>
          ) : null}
          <WhyStatusElement
            concept={activeConcept}
            allConcepts={concepts}
            evidence={evidence}
            isLoadingEvidence={isLoading}
            onSelectConceptId={handleSelectConceptId}
          />
        </div>
      ) : null}
    </Sheet>
  );
}
