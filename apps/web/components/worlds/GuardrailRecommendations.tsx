"use client";

import React from "react";
import type { GuardrailRecommendation } from "@gaps/contracts";
import worldsMessages from "@/messages/groups/worlds.json";
import { WorldIcon } from "./WorldIcon";

// Only the message groups this file renders (student routes ship only these).
const messages = { worlds: worldsMessages };

const G = messages.worlds.guardrail;

/**
 * E3.2 (B1, B2): the recommendations under a guardrail line: up to 3 topics the learner can tap.
 * A course opens directly; a suggested title goes through the topic check again.
 */
export function GuardrailRecommendations({
  recommendations,
  disabled,
  onPick,
}: {
  readonly recommendations: readonly GuardrailRecommendation[];
  readonly disabled?: boolean;
  readonly onPick: (rec: GuardrailRecommendation) => void;
}) {
  if (recommendations.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="guardrail-recommendations">
      <p className="font-body text-[14px] font-bold text-ink">{G.heading}</p>
      <ul className="flex flex-wrap gap-2">
        {recommendations.map((rec) => (
          <li key={rec.kind === "course" ? rec.courseId : rec.title}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(rec)}
              data-testid="guardrail-recommendation"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] border border-line bg-surface px-3 font-body text-[14px] font-bold text-primary hover:bg-primary-soft cursor-pointer disabled:opacity-50 ui-focus-ring"
            >
              {rec.kind === "course" ? <WorldIcon icon={rec.icon} size={18} /> : null}
              <span>{rec.title}</span>
              {rec.kind === "course" && rec.source === "staff" ? (
                <span className="font-body text-[12px] font-semibold text-muted">
                  {G.staffWritten}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
