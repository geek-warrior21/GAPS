"use client";

import React, { useState } from "react";
import type { RichTextDto } from "@gaps/contracts";
import { RichTextViewer } from "@/components/math/RichTextViewer";
import { WorldsDevShowcase } from "./WorldsDevShowcase";
import {
  Avatar,
  Button,
  Card,
  Frac,
  Mascot,
  Sheet,
  SparkIcon,
  SparksStar,
  Sprinkles,
  StatusChip,
  StatusIcon,
  type StatusType,
} from "@/components/ui";

const ALL_STATUSES: readonly StatusType[] = [
  "not_assessed",
  "needs_support",
  "developing",
  "demonstrated",
  "retained",
];

const SAMPLE_PROMPT: RichTextDto = [
  { t: "text", v: "What is" },
  { t: "frac", n: 3, d: 4 },
  { t: "text", v: "plus" },
  { t: "frac", n: 1, d: 2 },
  { t: "text", v: "? Write your answer as" },
  { t: "mixed", w: 1, n: 1, d: 4 },
  { t: "text", v: "or an equivalent fraction." },
];

export function DevUiPreviewClient() {
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <div className="min-h-screen bg-ground paper text-text">
      <header className="border-b border-line bg-surface">
        <div className="max-w-[1200px] mx-auto px-4 py-5 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Avatar initial="M" label="Meera" />
            <div>
              <h1 className="font-display font-bold text-[28px] sm:text-[36px] leading-[1.1] text-ink">
                UI component catalogue
              </h1>
              <p className="text-[14px] sm:text-[15px] text-muted">
                Developer preview of all tokens and primitives from docs/DESIGN.md
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <SparksStar value={125} />
          </div>
        </div>
      </header>

      <main className="max-w-[1200px] mx-auto px-4 py-8 sm:px-6 space-y-10">
        {/* 1. Buttons */}
        <section aria-labelledby="section-buttons" className="space-y-4">
          <h2
            id="section-buttons"
            className="font-display font-bold text-[22px] sm:text-[28px] leading-[1.2] text-ink"
          >
            Buttons
          </h2>

          <Card tone="surface" className="space-y-5">
            <div className="flex flex-wrap items-center gap-4">
              <Button variant="primary" size="md">
                Continue learning
              </Button>
              <Button variant="primary" size="lg" leadingIcon={<SparkIcon size={18} />}>
                Start quest
              </Button>
              <Button variant="secondary" size="md">
                Check
              </Button>
              <Button variant="secondary" size="lg">
                Try again
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <Button variant="quiet" size="md">
                Hint
              </Button>
              <Button variant="quiet" size="md">
                Another way
              </Button>
              <Button variant="quiet" size="lg">
                Show me an example
              </Button>
              <Button variant="text" size="md">
                Practice this
              </Button>
              <Button variant="primary" size="md" disabled>
                Disabled state
              </Button>
            </div>
          </Card>
        </section>

        {/* 2. Cards & Sprinkles */}
        <section aria-labelledby="section-cards" className="space-y-4">
          <h2
            id="section-cards"
            className="font-display font-bold text-[22px] sm:text-[28px] leading-[1.2] text-ink"
          >
            Cards and sprinkles
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card tone="hero" padding="lg">
              <Sprinkles />
              <div className="relative z-10 space-y-3">
                <StatusChip status="developing" />
                <h3 className="font-display font-bold text-[28px] sm:text-[36px] leading-[1.08] text-ink">
                  Pick up where you left off
                </h3>
                <p className="text-muted-on-sky">
                  Hero card using sky fill, ruled paper grid, lip depth, and sprinkles.
                </p>
                <div className="pt-1">
                  <Button variant="primary" size="md">
                    Continue learning
                  </Button>
                </div>
              </div>
            </Card>

            <Card tone="honey" padding="lg">
              <Sprinkles />
              <div className="relative z-10 space-y-3">
                <h3 className="font-display font-bold text-[22px] sm:text-[26px] leading-[1.2] text-ink">
                  Daily quest reward
                </h3>
                <p className="text-honey-ink font-medium">
                  Complete three activities today to collect bonus sparks.
                </p>
                <div className="inline-flex items-center gap-1.5 rounded-[var(--radius-xs)] bg-surface px-3 py-1.5 border border-honey-lip font-body font-bold text-honey-ink">
                  <SparkIcon />
                  <span className="tabular-nums">+20 Sparks</span>
                </div>
              </div>
            </Card>

            <Card tone="surface" className="space-y-2">
              <h3 className="font-display font-bold text-[20px] text-ink">Surface card</h3>
              <p className="text-text">Standard white card with 1px line border and card radius.</p>
            </Card>

            <Card tone="feedback" className="flex items-start gap-4">
              <Mascot mood="thinking" size={56} />
              <div className="space-y-1">
                <h3 className="font-display font-bold text-[20px] text-orange-ink">
                  Not yet, try looking at the parts again
                </h3>
                <p className="text-text">
                  Gentle formative feedback tone using feedback background and border.
                </p>
              </div>
            </Card>

            <Card tone="green" className="md:col-span-2 relative overflow-hidden">
              <Sprinkles />
              <div className="relative z-10 flex flex-wrap items-center gap-4">
                <Mascot mood="cheer" size={60} />
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-[22px] text-green-ink">
                    Celebration card
                  </h3>
                  <p className="text-text">
                    Success confirmation container using green border and cheer mascot.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </section>

        {/* 3. Status icons & chips */}
        <section aria-labelledby="section-status" className="space-y-4">
          <h2
            id="section-status"
            className="font-display font-bold text-[22px] sm:text-[28px] leading-[1.2] text-ink"
          >
            Status icons and chips
          </h2>

          <Card tone="surface" className="space-y-5">
            <div className="space-y-2">
              <h3 className="font-display font-bold text-[18px] text-ink">
                Standalone status icons
              </h3>
              <div className="flex flex-wrap items-center gap-4">
                {ALL_STATUSES.map((status) => (
                  <div
                    key={status}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-[var(--radius-md)] bg-surface-2 border border-line"
                  >
                    <StatusIcon status={status} size={22} />
                    <span className="text-[14px] font-medium text-muted">{status}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-display font-bold text-[18px] text-ink">Status chips</h3>
              <div className="flex flex-wrap items-center gap-3">
                {ALL_STATUSES.map((status) => (
                  <StatusChip key={status} status={status} />
                ))}
              </div>
            </div>
          </Card>
        </section>

        {/* 4. Fractions */}
        <section aria-labelledby="section-frac" className="space-y-4">
          <h2
            id="section-frac"
            className="font-display font-bold text-[22px] sm:text-[28px] leading-[1.2] text-ink"
          >
            Stacked fractions
          </h2>

          <Card tone="surface" className="space-y-5">
            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-2">
                <span className="text-[14px] text-muted">Small:</span>
                <Frac n={3} d={4} size="sm" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[14px] text-muted">Medium:</span>
                <Frac n={3} d={4} size="md" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[14px] text-muted">Large:</span>
                <Frac n={3} d={4} size="lg" />
              </div>
            </div>

            <div className="p-4 rounded-[var(--radius-md)] bg-surface-2 border border-line text-ink">
              <p className="mb-1 text-[14px] text-muted font-medium">
                Rendered inside RichTextViewer prompt:
              </p>
              <RichTextViewer segments={SAMPLE_PROMPT} size="lg" />
            </div>
          </Card>
        </section>

        {/* 5. Sparks star, Mascots, Avatars */}
        <section aria-labelledby="section-identity" className="space-y-4">
          <h2
            id="section-identity"
            className="font-display font-bold text-[22px] sm:text-[28px] leading-[1.2] text-ink"
          >
            Sparks, mascot, and avatars
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card tone="surface" className="space-y-4">
              <h3 className="font-display font-bold text-[18px] text-ink">Sparks star</h3>
              <div className="flex flex-wrap items-center gap-4">
                <SparksStar value={45} />
                <SparksStar value={1250} />
                <SparksStar value={12400} />
              </div>
              <div className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-ink">
                <SparkIcon size={16} />
                <span className="tabular-nums">+20 Sparks earned</span>
              </div>
            </Card>

            <Card tone="surface" className="space-y-4">
              <h3 className="font-display font-bold text-[18px] text-ink">Mascot moods</h3>
              <div className="flex flex-wrap items-center gap-5">
                <div className="flex flex-col items-center gap-1">
                  <Mascot mood="happy" size={64} />
                  <span className="text-[14px] text-muted">happy</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <Mascot mood="thinking" size={64} />
                  <span className="text-[14px] text-muted">thinking</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <Mascot mood="cheer" size={64} />
                  <span className="text-[14px] text-muted">cheer</span>
                </div>
              </div>
            </Card>

            <Card tone="surface" className="space-y-4">
              <h3 className="font-display font-bold text-[18px] text-ink">Avatars</h3>
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2.5">
                  <Avatar initial="M" />
                  <span className="font-semibold text-ink">Meera</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Avatar initial="A" />
                  <span className="font-semibold text-ink">Aarav</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Avatar initial="K" />
                  <span className="font-semibold text-ink">Kabir</span>
                </div>
              </div>
            </Card>
          </div>
        </section>

        {/* 6. Sheet */}
        <section aria-labelledby="section-sheet" className="space-y-4">
          <h2
            id="section-sheet"
            className="font-display font-bold text-[22px] sm:text-[28px] leading-[1.2] text-ink"
          >
            Sheet drawer and panel
          </h2>

          <Card tone="surface" className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-text max-w-xl">
              Slides up from the bottom under 768px with a grab handle and docks as a 420px side
              panel on wider screens, trapping focus with Escape and close button support.
            </p>
            <Sheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              title="Parts of a whole"
              description="Recent practice summary and guided next step."
              trigger={
                <Button variant="secondary" size="md" data-testid="open-sheet-btn">
                  Open sheet preview
                </Button>
              }
            >
              <div className="space-y-5">
                <StatusChip status="developing" />
                <p className="text-text">
                  You explored equal parts using <Frac n={3} d={4} size="sm" /> and noticed that all
                  equal shares have the same size.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <Button variant="primary" size="md" onClick={() => setSheetOpen(false)}>
                    Practice this
                  </Button>
                  <Button variant="quiet" size="md" onClick={() => setSheetOpen(false)}>
                    Close details
                  </Button>
                </div>
              </div>
            </Sheet>
          </Card>
        </section>

        <WorldsDevShowcase />
      </main>
    </div>
  );
}
