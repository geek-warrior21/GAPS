"use client";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { WELCOME_AI_COPY as COPY, formatAiDailyLimitLine } from "./welcome-ai-copy";

export interface WelcomeAiStepProps {
  readonly personalizationEligible: boolean;
  readonly dailyCallsLimit: number;
  readonly isBusy: boolean;
  readonly onDecision: (enabled: boolean) => void;
}

/** The /welcome AI-help step: its code and strings load when the step opens (Session 10). */
export default function WelcomeAiStep(props: WelcomeAiStepProps) {
  const { isBusy } = props;
  return (
    <Card tone="surface" data-testid="welcome-step-ai" className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-[1.12] text-ink">
          {COPY.aiStepHeading}
        </h1>
        <p className="font-body text-sm sm:text-base text-text leading-relaxed">
          {COPY.aiStepLead}
        </p>
      </div>

      <div className="p-4 sm:p-5 rounded-2xl bg-surface-2 border border-line space-y-3">
        <p className="font-body text-sm text-ink leading-relaxed">{COPY.aiStepWhatSent}</p>
        {props.personalizationEligible ? (
          <p
            className="font-body text-sm text-ink leading-relaxed"
            data-testid="welcome-ai-planning-sentence"
          >
            {COPY.aiStepPlanning}
          </p>
        ) : null}
        <p className="font-body text-sm font-semibold text-text leading-relaxed">
          {COPY.aiStepControlHeading} {formatAiDailyLimitLine(props.dailyCallsLimit)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          size="lg"
          disabled={isBusy}
          onClick={() => props.onDecision(true)}
          data-testid="welcome-ai-yes"
        >
          {isBusy ? COPY.aiSaving : COPY.aiStepYes}
        </Button>
        <Button
          variant="quiet"
          size="md"
          disabled={isBusy}
          onClick={() => props.onDecision(false)}
          data-testid="welcome-ai-no"
        >
          {COPY.aiStepNo}
        </Button>
      </div>
    </Card>
  );
}
