"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { ComponentRole } from "@gaps/contracts/intel";
import { REGISTRY_ENTRIES, estimateTokens, registryForPrompt } from "@gaps/registry";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

const ROLE_FILTERS: readonly ("all" | ComponentRole)[] = [
  "all",
  "frame",
  "item",
  "input",
  "visual",
  "teach",
  "scaffold",
  "reflect",
  "meta",
  "injected",
  "rules_only",
];

function formatKnobsSummary(knobs: Record<string, readonly (string | boolean)[]>): string {
  const entries = Object.entries(knobs);
  if (entries.length === 0) return "None";
  return entries.map(([k, v]) => `${k}: ${v.join(" | ")}`).join(", ");
}

export function ComponentsConsoleClient() {
  const [roleFilter, setRoleFilter] = useState<"all" | ComponentRole>("all");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [screenReader, setScreenReader] = useState(false);

  const visibleEntries =
    roleFilter === "all"
      ? REGISTRY_ENTRIES
      : REGISTRY_ENTRIES.filter((entry) => entry.spec.role === roleFilter);

  const plannableCount = REGISTRY_ENTRIES.filter((e) => e.spec.plannable).length;
  const learnMenuTokens = estimateTokens(registryForPrompt("learn"));

  return (
    <main className="min-h-screen bg-surface-2 px-4 py-6 md:px-8 md:py-8">
      <div className="max-w-[1160px] mx-auto space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
          <div className="space-y-1.5">
            <p className="font-body text-[13px] font-bold text-primary-deep">Pilot Console</p>
            <h1 className="font-display font-bold text-[28px] md:text-[34px] text-ink leading-[1.15]">
              Component Registry Catalogue
            </h1>
            <p className="font-body text-[15px] text-muted max-w-[68ch]">
              Every registered UI component rendered across its fixtures through the single Screen
              renderer. Domain-neutral fixtures only.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/home"
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-md)] border border-line bg-surface px-4 font-body text-[14px] font-bold text-ink hover:bg-primary-soft ui-focus-ring"
            >
              Student Home
            </Link>
          </div>
        </header>

        <Card tone="surface" padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 font-body text-[14px]">
              <span
                data-testid="console-component-count"
                className="rounded-full bg-primary-soft border border-primary-tint px-3 py-1 font-bold text-primary-deep tabular-nums"
              >
                {REGISTRY_ENTRIES.length} components ({plannableCount} plannable)
              </span>
              <span
                data-testid="console-prompt-tokens"
                className="rounded-full bg-surface-2 border border-line px-3 py-1 font-semibold text-ink tabular-nums"
              >
                Learn menu: ~{learnMenuTokens} tokens
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={reducedMotion ? "primary" : "quiet"}
                size="md"
                aria-pressed={reducedMotion}
                data-testid="console-toggle-reduced-motion"
                onClick={() => setReducedMotion((v) => !v)}
              >
                {reducedMotion ? "Reduced motion: On" : "Reduced motion: Off"}
              </Button>
              <Button
                variant={screenReader ? "primary" : "quiet"}
                size="md"
                aria-pressed={screenReader}
                data-testid="console-toggle-screen-reader"
                onClick={() => setScreenReader((v) => !v)}
              >
                {screenReader ? "Screen reader mode: On" : "Screen reader mode: Off"}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter components by role">
            {ROLE_FILTERS.map((role) => {
              const active = roleFilter === role;
              return (
                <button
                  key={role}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRoleFilter(role)}
                  className={`min-h-[44px] rounded-full border px-3.5 font-body text-[13px] font-bold transition-colors ui-focus-ring cursor-pointer ${
                    active
                      ? "border-primary bg-primary text-surface"
                      : "border-line bg-surface-2 text-ink hover:bg-primary-soft"
                  }`}
                >
                  {role === "all" ? "All roles" : role}
                </button>
              );
            })}
          </div>
        </Card>

        <div className="space-y-6">
          {visibleEntries.map((entry) => {
            const { spec, purpose, fixtures } = entry;
            return (
              <section
                key={spec.id}
                aria-labelledby={`comp-heading-${spec.id}`}
                data-testid={`console-entry-${spec.id}`}
                className="rounded-[var(--radius-lg)] border border-line bg-surface p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                  <div className="space-y-1">
                    <h2
                      id={`comp-heading-${spec.id}`}
                      className="font-display font-bold text-[20px] text-ink"
                    >
                      {spec.id}
                    </h2>
                    <p className="font-body text-[14px] text-muted">{purpose}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 font-body text-[12px] font-bold">
                    <span className="rounded-full bg-surface-2 border border-line px-2.5 py-1 text-ink">
                      role: {spec.role}
                    </span>
                    <span className="rounded-full bg-surface-2 border border-line px-2.5 py-1 text-ink">
                      {spec.plannable ? "plannable" : "runtime/rules"}
                    </span>
                    <span className="rounded-full bg-surface-2 border border-line px-2.5 py-1 text-ink tabular-nums">
                      ~{spec.estSeconds}s
                    </span>
                    {spec.fallbackId ? (
                      <span className="rounded-full bg-surface-2 border border-line px-2.5 py-1 text-muted">
                        fallback: {spec.fallbackId}
                      </span>
                    ) : null}
                  </div>
                </div>

                <dl className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[13px] font-body bg-surface-2 rounded-[var(--radius-md)] p-3 border border-line">
                  <div>
                    <dt className="font-bold text-muted">Knobs</dt>
                    <dd className="text-ink">{formatKnobsSummary(spec.knobs)}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-muted">Refs</dt>
                    <dd className="text-ink">
                      {spec.refs.length === 0 ? "None" : spec.refs.join(", ")}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-muted">Modes</dt>
                    <dd className="text-ink">{spec.modes.join(", ")}</dd>
                  </div>
                </dl>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {fixtures.map((fixture) => (
                    <div
                      key={fixture.id}
                      data-testid={`console-fixture-${spec.id}-${fixture.id}`}
                      className="rounded-[var(--radius-md)] border border-line bg-surface-2 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-body text-[14px] font-bold text-ink">
                          {fixture.label}
                        </h3>
                        <span className="font-body text-[12px] text-muted">{fixture.id}</span>
                      </div>

                      <div className="rounded-[var(--radius-md)] bg-surface border border-line p-3">
                        <Screen
                          accessibility={{ reducedMotion, screenReader }}
                          screen={{
                            mood: "calm",
                            components: [
                              {
                                c: spec.id,
                                v: spec.version,
                                props: fixture.props,
                                content: fixture.content,
                              },
                            ],
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </main>
  );
}
