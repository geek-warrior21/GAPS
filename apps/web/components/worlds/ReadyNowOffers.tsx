"use client";

import React from "react";
import type { CatalogOffer } from "@gaps/contracts";
import worldsMessages from "@/messages/groups/worlds.json";
import { WorldIcon } from "./WorldIcon";

// Only the message groups this file renders (student routes ship only these).
const messages = { worlds: worldsMessages };

const R = messages.worlds.readyNow;

/**
 * Session 15 (catalog first): topics already in Gaps that match what the learner typed. Each opens
 * straight away (no model call); "Something else" makes a new world for the typed text.
 */
export function ReadyNowOffers({
  offers,
  disabled,
  onPick,
  onSomethingElse,
}: {
  readonly offers: readonly CatalogOffer[];
  readonly disabled?: boolean;
  readonly onPick: (offer: CatalogOffer) => void;
  /** Absent when the learner cannot make a new world (only what is in Gaps is offered). */
  readonly onSomethingElse?: () => void;
}) {
  if (offers.length === 0) return null;
  return (
    <div
      role="status"
      className="rounded-[var(--radius-md)] bg-surface border border-line p-3.5 space-y-2"
      data-testid="ready-now-offers"
    >
      <div>
        <p className="font-body text-[14px] font-bold text-ink">{R.heading}</p>
        <p className="font-body text-[13px] text-muted">{R.subheading}</p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {offers.map((offer) => (
          <li key={offer.courseId}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(offer)}
              data-testid="ready-now-offer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] border border-line bg-surface px-3 font-body text-[14px] font-bold text-primary hover:bg-primary-soft cursor-pointer disabled:opacity-50 ui-focus-ring"
            >
              <WorldIcon icon={offer.icon} size={18} />
              <span>{offer.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {onSomethingElse ? (
        <div className="space-y-1">
          <button
            type="button"
            disabled={disabled}
            onClick={onSomethingElse}
            data-testid="ready-now-something-else"
            className="inline-flex min-h-[44px] items-center font-body text-[14px] font-bold text-primary hover:underline cursor-pointer disabled:opacity-50 ui-focus-ring rounded-[var(--radius-sm)]"
          >
            {R.somethingElse}
          </button>
          <p className="font-body text-[12px] text-muted">{R.somethingElseHint}</p>
        </div>
      ) : null}
    </div>
  );
}
