"use client";

import React, { useEffect, useState } from "react";
import type { LearnerPrefsResponse } from "@gaps/contracts";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import profileMessages from "@/messages/groups/profile.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { profile: profileMessages };

const MAX_INTERESTS = 3;
const COPY = messages.profile;

/**
 * Profile → "How I like to learn" (I7, INTELLIGENCE §A7, §A20.9): up to three interests from the
 * fixed list and a reading level. Optional, skippable, never asked during onboarding.
 */
export function LearningPrefsCard() {
  const [prefs, setPrefs] = useState<LearnerPrefsResponse | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [readingLevel, setReadingLevel] = useState<"simpler" | "standard">("standard");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    let active = true;
    void fetch("/api/v1/profile/learning")
      .then((res) => (res.ok ? (res.json() as Promise<LearnerPrefsResponse>) : null))
      .then((data) => {
        if (!active || !data) return;
        setPrefs(data);
        setInterests([...data.interests]);
        setReadingLevel(data.readingLevel);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  if (!prefs) return null;

  const toggleInterest = (id: string) => {
    setState("idle");
    setInterests((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= MAX_INTERESTS
          ? prev
          : [...prev, id],
    );
  };

  const save = async () => {
    setState("saving");
    try {
      const res = await fetch("/api/v1/profile/learning", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interests, readingLevel }),
      });
      setState(res.ok ? "saved" : "error");
    } catch {
      setState("error");
    }
  };

  return (
    <Card tone="surface" className="space-y-4" data-testid="profile-learning-prefs">
      <div className="space-y-1">
        <h2 className="font-display font-bold text-[20px] leading-tight text-ink">
          {COPY.learnHeading}
        </h2>
        <p className="text-sm text-muted leading-relaxed">{COPY.learnLead}</p>
      </div>

      <fieldset className="space-y-2">
        <legend className="font-body text-sm font-semibold text-ink">{COPY.learnInterests}</legend>
        <p className="font-body text-[13px] text-muted">{COPY.learnInterestsMax}</p>
        <div className="flex flex-wrap gap-2">
          {prefs.interestOptions.map((opt) => {
            const selected = interests.includes(opt.id);
            const disabled = !selected && interests.length >= MAX_INTERESTS;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => toggleInterest(opt.id)}
                data-testid={`interest-${opt.id}`}
                className={`min-h-[44px] rounded-[var(--radius-md)] border-2 px-3 font-body text-[14px] font-semibold ui-focus-ring disabled:opacity-60 ${
                  selected
                    ? "border-primary bg-primary-soft text-primary-deep"
                    : "border-line bg-surface text-ink"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="font-body text-sm font-semibold text-ink">{COPY.learnReading}</legend>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["standard", COPY.learnReadingStandard],
              ["simpler", COPY.learnReadingSimpler],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              data-testid={`reading-${value}`}
              className={`inline-flex min-h-[44px] cursor-pointer items-center rounded-[var(--radius-md)] border-2 px-3 font-body text-[14px] font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${
                readingLevel === value
                  ? "border-primary bg-primary-soft text-primary-deep"
                  : "border-line bg-surface text-ink"
              }`}
            >
              <input
                type="radio"
                name="reading-level"
                value={value}
                checked={readingLevel === value}
                onChange={() => {
                  setState("idle");
                  setReadingLevel(value);
                }}
                className="sr-only"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          size="md"
          disabled={state === "saving"}
          onClick={() => void save()}
          data-testid="profile-learning-save"
        >
          {COPY.learnSave}
        </Button>
        {state === "saved" ? (
          <span role="status" className="font-body text-sm font-semibold text-green-ink">
            {COPY.learnSaved}
          </span>
        ) : null}
        {state === "error" ? (
          <span role="alert" className="font-body text-sm font-semibold text-orange-ink">
            {COPY.learnError}
          </span>
        ) : null}
      </div>
    </Card>
  );
}
