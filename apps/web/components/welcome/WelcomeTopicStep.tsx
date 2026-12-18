"use client";

import type { CatalogOffer, CatalogSuggestionItem, GuardrailRecommendation } from "@gaps/contracts";
import audienceMessages from "@/messages/groups/audience.json";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CatalogSearchBox } from "@/components/worlds/CatalogSearchBox";
import { GuardrailRecommendations } from "@/components/worlds/GuardrailRecommendations";
import { ReadyNowOffers } from "@/components/worlds/ReadyNowOffers";
import { WELCOME_BASE_COPY } from "./welcome-copy";
import { WELCOME_TOPIC_COPY } from "./welcome-topic-copy";

const COPY = { ...WELCOME_BASE_COPY, ...WELCOME_TOPIC_COPY };

export interface WelcomeTopicMessage {
  readonly text: string;
  readonly retryable: boolean;
  readonly offerSolveWithMe?: boolean;
  readonly recommendations?: readonly GuardrailRecommendation[];
}

export type WelcomeSuggestionPick =
  | Pick<Extract<CatalogSuggestionItem, { kind: "course" }>, "kind" | "courseId">
  | { readonly kind: "explore_topic"; readonly topicText: string };

export interface SelectedWelcomeWorld {
  readonly key: string;
  readonly title: string;
  readonly pick: WelcomeSuggestionPick;
}

export interface WelcomeTopicStepProps {
  readonly adultVoice: boolean;
  readonly aiAllowed: boolean;
  readonly catalogSearchOnly: boolean;
  readonly showAiPromptCard: boolean;
  readonly isBusy: boolean;
  readonly suggestions: readonly CatalogSuggestionItem[];
  readonly selectedWorlds: readonly SelectedWelcomeWorld[];
  readonly topicMessage: WelcomeTopicMessage | null;
  readonly customTopic: string;
  readonly onCustomTopicChange: (value: string) => void;
  readonly onBack: () => void;
  readonly onCustomTopicStart: () => void;
  readonly onSuggestionPick: (item: WelcomeSuggestionPick) => void;
  readonly onToggleWorld: (world: SelectedWelcomeWorld) => void;
  readonly onConfirmWorlds: () => void;
  readonly onOpenSolve: () => void;
  readonly onOpenAiStep: () => void;
  /** Session 15: "Ready now" topics for the typed text (catalog first). */
  readonly readyNow?: readonly CatalogOffer[];
  readonly onReadyNowPick?: (courseId: string) => void;
  readonly onSomethingElse?: () => void;
}

export function selectionKeyFor(item: WelcomeSuggestionPick): string {
  return item.kind === "course"
    ? `course:${item.courseId}`
    : `topic:${item.topicText.toLowerCase()}`;
}

/** The /welcome topic step: pick 1-3 worlds from suggestions or search, then start learning. */
export default function WelcomeTopicStep(props: WelcomeTopicStepProps) {
  const { aiAllowed, isBusy, topicMessage, customTopic, selectedWorlds } = props;
  const selectedKeys = new Set(selectedWorlds.map((w) => w.key));

  return (
    <div data-testid="welcome-step-topic" className="space-y-6">
      <Card tone="surface" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-[1.12] text-ink">
              {props.adultVoice ? audienceMessages.adultWelcomeTopicHeading : COPY.topicHeading}
            </h1>
            <p className="font-body text-sm sm:text-base text-muted">
              {aiAllowed ? COPY.topicSubheadingWithAi : COPY.topicSubheading}
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={props.onBack}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-line bg-surface-2 hover:bg-line font-body text-xs sm:text-sm font-bold text-ink cursor-pointer ui-focus-ring"
          >
            {COPY.backToLevel}
          </button>
        </div>

        <div className="pt-1 space-y-2">
          <CatalogSearchBox
            testIdPrefix="welcome-search"
            disabled={isBusy}
            onPick={(courseId, title) =>
              props.onToggleWorld({
                key: `course:${courseId}`,
                title: title ?? courseId,
                pick: { kind: "course", courseId },
              })
            }
          />
          {!aiAllowed && !props.catalogSearchOnly ? (
            <p className="font-body text-xs text-muted">{COPY.topicNeedsAi}</p>
          ) : null}
        </div>

        {aiAllowed && (
          <form
            className="flex flex-col sm:flex-row gap-3 sm:items-end pt-2 border-t border-line"
            onSubmit={(e) => {
              e.preventDefault();
              props.onCustomTopicStart();
            }}
          >
            <label className="flex-1 space-y-1.5">
              <span className="font-body text-sm font-semibold text-ink">
                {COPY.customTopicLabel}
              </span>
              <input
                type="text"
                data-testid="welcome-topic-input"
                value={customTopic}
                maxLength={120}
                onChange={(e) => props.onCustomTopicChange(e.target.value)}
                placeholder={COPY.customTopicPlaceholder}
                className="w-full min-h-[48px] px-4 py-3 bg-surface-2 border-2 border-line rounded-xl text-ink font-body font-bold text-base focus:border-primary ui-focus-ring"
              />
            </label>
            <Button
              type="submit"
              variant="secondary"
              size="lg"
              disabled={isBusy || customTopic.trim().length < 2}
              data-testid="welcome-topic-submit"
            >
              {isBusy ? COPY.customTopicStarting : COPY.customTopicSubmit}
            </Button>
          </form>
        )}

        {props.readyNow && props.readyNow.length > 0 ? (
          <ReadyNowOffers
            offers={props.readyNow}
            disabled={isBusy}
            onPick={(offer) => props.onReadyNowPick?.(offer.courseId)}
            {...(props.onSomethingElse ? { onSomethingElse: props.onSomethingElse } : {})}
          />
        ) : null}

        {topicMessage && (
          <div
            data-testid="welcome-topic-message"
            role="status"
            className="p-4 bg-feedback-bg border border-feedback-line text-orange-ink rounded-2xl text-sm font-bold flex flex-wrap items-center justify-between gap-3"
          >
            <span>{topicMessage.text}</span>
            {topicMessage.recommendations && topicMessage.recommendations.length > 0 ? (
              <div className="w-full">
                <GuardrailRecommendations
                  recommendations={topicMessage.recommendations}
                  disabled={isBusy}
                  onPick={(rec) =>
                    props.onSuggestionPick(
                      rec.kind === "course"
                        ? { kind: "course", courseId: rec.courseId }
                        : { kind: "explore_topic", topicText: rec.title },
                    )
                  }
                />
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {topicMessage.offerSolveWithMe && (
                <Button variant="primary" size="md" disabled={isBusy} onClick={props.onOpenSolve}>
                  {COPY.openSolveButton}
                </Button>
              )}
              {topicMessage.retryable && (
                <Button
                  variant="secondary"
                  size="md"
                  disabled={isBusy}
                  onClick={props.onCustomTopicStart}
                >
                  {COPY.retryButton}
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          {props.suggestions.map((item) => {
            const needsAi = item.kind === "explore_topic" && !aiAllowed;
            const pick: WelcomeSuggestionPick =
              item.kind === "course"
                ? { kind: "course", courseId: item.courseId }
                : { kind: "explore_topic", topicText: item.topicText };
            const key = selectionKeyFor(pick);
            const selected = selectedKeys.has(key);
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                data-testid={`welcome-suggestion-${item.id}`}
                disabled={isBusy || needsAi}
                onClick={() => props.onToggleWorld({ key, title: item.title, pick })}
                className={`min-h-[104px] p-4 rounded-2xl border-2 text-left flex flex-col justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring ${
                  selected
                    ? "border-primary bg-primary/10"
                    : "border-line bg-surface-2 hover:border-primary"
                }`}
              >
                <div className="space-y-1">
                  <span className="inline-block font-body text-xs font-bold text-primary tracking-wide">
                    {item.categoryTitle}
                  </span>
                  <h2 className="font-display font-bold text-lg text-ink leading-snug">
                    {item.title}
                  </h2>
                </div>
                <p className="font-body text-xs text-muted">
                  {needsAi ? COPY.suggestionNeedsAi : item.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="pt-3 border-t border-line flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p
              className="font-body text-sm font-bold text-ink"
              data-testid="welcome-selected-count"
            >
              {selectedWorlds.length > 0
                ? COPY.selectedCount.replace("{count}", String(selectedWorlds.length))
                : COPY.pickPrompt}
            </p>
            {selectedWorlds.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selectedWorlds.map((w) => (
                  <button
                    key={w.key}
                    type="button"
                    disabled={isBusy}
                    onClick={() => props.onToggleWorld(w)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-primary bg-primary-soft px-3 py-1 font-body text-xs font-bold text-primary-deep"
                  >
                    <span>{w.title}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="primary"
            size="lg"
            disabled={isBusy || selectedWorlds.length === 0}
            onClick={props.onConfirmWorlds}
            data-testid="welcome-start-learning"
          >
            {isBusy ? COPY.startingWorlds : COPY.startLearning}
          </Button>
        </div>
      </Card>

      {props.showAiPromptCard && (
        <Card tone="honey" className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h2 className="font-display font-bold text-lg text-ink">{COPY.aiPromptCardHeading}</h2>
            <p className="font-body text-sm text-text">{COPY.aiPromptCardBody}</p>
          </div>
          <Button
            variant="secondary"
            size="md"
            disabled={isBusy}
            onClick={props.onOpenAiStep}
            data-testid="welcome-open-ai-step"
          >
            {COPY.aiPromptCardButton}
          </Button>
        </Card>
      )}
    </div>
  );
}
