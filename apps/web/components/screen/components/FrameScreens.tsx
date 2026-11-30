"use client";

import React from "react";
import type { GoalBannerContent, GoalBannerProps, TextFrameProps } from "@gaps/registry";
import { Card } from "@/components/ui/Card";
import type { ScreenRenderContext } from "../types";

export function TextFrameScreen({ props, a11y }: ScreenRenderContext<TextFrameProps, unknown>) {
  const tone =
    props.kind === "hook" ? "hero" : props.kind === "encouragement" ? "green" : "surface";
  const badgeLabel =
    props.kind === "hook"
      ? "Let us explore"
      : props.kind === "encouragement"
        ? "Keep going"
        : "Up next";

  return (
    <Card
      tone={tone}
      padding="md"
      data-testid={`screen-text-frame-${props.kind}`}
      className={a11y.reducedMotion ? "" : "transition-colors duration-150"}
    >
      <p className="font-body text-[13px] font-bold text-primary-deep mb-1">{badgeLabel}</p>
      <p className="font-body text-[17px] leading-[1.45] text-ink">{props.text}</p>
    </Card>
  );
}

export function GoalBannerScreen({
  content,
}: ScreenRenderContext<GoalBannerProps, Partial<GoalBannerContent>>) {
  const goalText =
    typeof content?.studentGoal === "string" && content.studentGoal.trim().length > 0
      ? content.studentGoal.trim()
      : "Work through today's steps calmly.";

  return (
    <div
      data-testid="screen-goal-banner"
      className="rounded-[var(--radius-md)] bg-sky border border-sky-lip/80 px-4 py-3 flex items-center justify-between gap-3"
    >
      <div className="min-w-0">
        <p className="font-body text-[12px] font-bold text-primary-deep">Today&apos;s goal</p>
        <p className="font-display font-bold text-[18px] text-ink leading-[1.25]">{goalText}</p>
      </div>
    </div>
  );
}
