"use client";

import React, { useState } from "react";
import type {
  LessonActivity,
  LessonActivityConfig,
  SimulationConfig,
  FractionStripSimulation,
  CircuitSimulation,
  NumberLineSimulation,
} from "@gaps/contracts";
import { SparkIcon } from "@/components/ui/SparksStar";
import { SandboxElementRenderer } from "./sandbox-registry";

export interface ServerCheckResult {
  isCorrect: boolean;
  feedback: string;
}

interface LessonActivityRendererProps {
  activity: LessonActivity;
  isSubmitting: boolean;
  onRespond: (response: unknown) => Promise<void>;
  isFinalActivity?: boolean;
  /** Result of a server-graded check, shown until the learner continues. */
  serverResult?: ServerCheckResult | null;
  onContinue?: () => void;
  /** Present after a missed generated check awaiting "Let me try again" vs "Show me another way". */
  missChoiceFeedback?: string | null;
  onMissChoice?: (choice: "try_again" | "another_way") => Promise<void>;
  /** Shown under a check's result, e.g. to mark it as practice feedback. */
  feedbackNote?: string;
}

function extractSimulation(cfg: LessonActivityConfig): SimulationConfig | null {
  if (cfg.type === "interactive_manipulation") return cfg.simulation;
  if (cfg.type === "predict_and_observe") return cfg.simulation ?? null;
  if (cfg.type === "guided_practice") return cfg.simulation ?? null;
  return null;
}

function ActivitySvgIcon({
  kind,
}: {
  kind:
    | "intro"
    | "explore"
    | "predict"
    | "challenge"
    | "check"
    | "pause"
    | "number_line"
    | "sorting"
    | "eye"
    | "ok"
    | "hint";
}) {
  switch (kind) {
    case "intro":
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
          <path d="M5 17a3 3 0 0 1 3-3h11" />
        </svg>
      );
    case "explore":
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case "predict":
    case "eye":
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      );
    case "challenge":
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4" />
        </svg>
      );
    case "check":
    case "ok":
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      );
    case "pause":
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <line x1="10" y1="9" x2="10" y2="15" />
          <line x1="14" y1="9" x2="14" y2="15" />
        </svg>
      );
    case "number_line":
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="7" y1="9" x2="7" y2="15" />
          <line x1="12" y1="8" x2="12" y2="16" />
          <line x1="17" y1="9" x2="17" y2="15" />
        </svg>
      );
    case "sorting":
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="7" height="7" rx="1.5" />
          <rect x="14" y="4" width="7" height="7" rx="1.5" />
          <rect x="3" y="13" width="7" height="7" rx="1.5" />
          <rect x="14" y="13" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "hint":
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
          <path d="M9 18h6" />
          <path d="M10 22h4" />
        </svg>
      );
  }
}

export function LessonActivityRenderer({
  activity,
  isSubmitting,
  onRespond,
  isFinalActivity = false,
  serverResult = null,
  onContinue,
  missChoiceFeedback = null,
  onMissChoice,
  feedbackNote,
}: LessonActivityRendererProps) {
  const { config } = activity;
  const initialSim = extractSimulation(config);

  // 1. Simulation States
  const [stripParts, setStripParts] = useState(() =>
    initialSim?.simulationKind === "fraction_strip" ? (initialSim.initialParts ?? 4) : 4,
  );
  const [stripShaded, setStripShaded] = useState(() =>
    initialSim?.simulationKind === "fraction_strip" ? (initialSim.initialShaded ?? 1) : 1,
  );
  const [circuitSwitch, setCircuitSwitch] = useState<"open" | "closed">(() =>
    initialSim?.simulationKind === "circuit_loop"
      ? (initialSim.initialSwitchState ?? "open")
      : "open",
  );
  const [circuitWire, setCircuitWire] = useState(() =>
    initialSim?.simulationKind === "circuit_loop"
      ? (initialSim.initialWireConnected ?? true)
      : true,
  );

  // 2. Prediction States
  const [selectedPrediction, setSelectedPrediction] = useState<string | null>(null);
  const [hasRevealedPrediction, setHasRevealedPrediction] = useState(false);

  // 3. Guided Practice States
  const [guidedFeedback, setGuidedFeedback] = useState<{
    type: "success" | "retry";
    message: string;
  } | null>(null);
  const [guidedSolved, setGuidedSolved] = useState(false);

  // 4. Independent Check States
  const [independentAnswer, setIndependentAnswer] = useState("");
  const [checkSubmitted, setCheckSubmitted] = useState(false);
  const [checkResult, setCheckResult] = useState<{
    isCorrect: boolean;
    explanation: string;
  } | null>(null);

  // 5. Number Line Activity States
  const [numberLinePosition, setNumberLinePosition] = useState<number>(() => {
    if (config.type === "number_line") return config.start;
    if (initialSim?.simulationKind === "number_line") return initialSim.start;
    return 0;
  });
  const [numberLineHops, setNumberLineHops] = useState<number[]>(() => {
    if (config.type === "number_line") return [config.start];
    if (initialSim?.simulationKind === "number_line") return [initialSim.start];
    return [0];
  });
  const [numberLineAnswer, setNumberLineAnswer] = useState("");
  const [numberLineSubmitted, setNumberLineSubmitted] = useState(false);
  const [numberLineLocalResult, setNumberLineLocalResult] = useState<{
    isCorrect: boolean;
    explanation: string;
  } | null>(null);

  // 6. Sorting Activity States
  const [sortingPlacements, setSortingPlacements] = useState<Record<string, string>>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = sessionStorage.getItem(`gaps_sorting_${activity.id}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed as Record<string, string>;
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    return {};
  });

  const handleSortingPlacementsChange = (newPlacements: Record<string, string>) => {
    setSortingPlacements(newPlacements);
    if (typeof window !== "undefined") {
      try {
        if (Object.keys(newPlacements).length === 0) {
          sessionStorage.removeItem(`gaps_sorting_${activity.id}`);
        } else {
          sessionStorage.setItem(`gaps_sorting_${activity.id}`, JSON.stringify(newPlacements));
        }
      } catch {
        // ignore storage errors
      }
    }
  };

  // Render Simulation Widget through registered sandbox.* element cleanly
  const renderSimulation = (sim: SimulationConfig) => {
    if (sim.simulationKind === "fraction_strip") {
      return (
        <SandboxElementRenderer
          block={{
            id: `${activity.id}-fraction-strip`,
            type: "sandbox.fraction_strip",
            props: {
              config: sim as FractionStripSimulation,
              currentParts: stripParts,
              currentShaded: stripShaded,
              onChangeParts: setStripParts,
              onChangeShaded: setStripShaded,
            },
          }}
        />
      );
    }
    if (sim.simulationKind === "circuit_loop") {
      return (
        <SandboxElementRenderer
          block={{
            id: `${activity.id}-circuit-loop`,
            type: "sandbox.circuit_loop",
            props: {
              config: sim as CircuitSimulation,
              switchState: circuitSwitch,
              wireConnected: circuitWire,
              onToggleSwitch: () =>
                setCircuitSwitch((prev) => (prev === "open" ? "closed" : "open")),
              onToggleWire: () => setCircuitWire((prev) => !prev),
            },
          }}
        />
      );
    }
    if (sim.simulationKind === "number_line") {
      return (
        <SandboxElementRenderer
          block={{
            id: `${activity.id}-number-line`,
            type: "sandbox.number_line",
            props: {
              config: sim as NumberLineSimulation,
              currentPosition: numberLinePosition,
              hops: numberLineHops,
              onPositionChange: (pos, dir) => {
                setNumberLinePosition(pos);
                if (dir === "reset") {
                  setNumberLineHops([pos]);
                } else {
                  setNumberLineHops((prev) => [...prev, pos]);
                }
              },
            },
          }}
        />
      );
    }
    return null;
  };

  // --- 1. INTRO ACTIVITY ---
  if (config.type === "intro") {
    return (
      <div className="space-y-5">
        <div className="p-6 md:p-8 bg-surface rounded-[28px] border border-line space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[var(--radius-md)] bg-primary-soft text-primary-deep flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="intro" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-primary-deep">
                New idea
              </span>
              <h2 className="font-display text-[20px] md:text-[22px] font-bold text-ink">
                {config.headline}
              </h2>
            </div>
          </div>

          <div className="p-5 rounded-[var(--radius-md)] border border-line bg-surface-2">
            <p className="whitespace-pre-line font-body text-[16px] text-ink leading-[1.5]">
              {config.body}
            </p>
          </div>

          {config.hookQuestion && (
            <div className="p-4 bg-honey-soft border border-honey-lip rounded-[var(--radius-md)] space-y-1.5">
              <div className="flex items-center gap-2 text-honey-ink font-body font-bold text-[13px]">
                <ActivitySvgIcon kind="hint" />
                <span>Think about this</span>
              </div>
              <p className="font-body text-[15px] font-bold text-ink">{config.hookQuestion}</p>
            </div>
          )}

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onRespond({ acknowledged: true })}
              className="min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[16px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
            >
              {isSubmitting ? "Saving…" : isFinalActivity ? "Finish lesson" : "Explore"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- 2. INTERACTIVE MANIPULATION ACTIVITY ---
  if (config.type === "interactive_manipulation") {
    return (
      <div className="space-y-5">
        <div className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[var(--radius-md)] bg-sky text-primary-deep flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="explore" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-primary-deep">
                Try it out
              </span>
              <h2 className="font-display text-[20px] font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <p className="font-body text-[15px] text-muted">{activity.instructions}</p>
        </div>

        {renderSimulation(config.simulation)}

        <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-surface rounded-[var(--radius-lg)] border border-line">
          <p className="font-body text-[14px] text-muted">
            Explore the model above, then continue when you are ready.
          </p>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              if (config.simulation.simulationKind === "fraction_strip") {
                onRespond({ parts: stripParts, shaded: stripShaded });
              } else {
                onRespond({ switchState: circuitSwitch, wireConnected: circuitWire });
              }
            }}
            className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
          >
            {isSubmitting ? "Saving…" : "Continue"}
          </button>
        </div>
      </div>
    );
  }

  // --- 3. PREDICT AND OBSERVE ACTIVITY ---
  if (config.type === "predict_and_observe") {
    const chosenOption = config.predictionChoices.find((c) => c.id === selectedPrediction) ?? null;
    return (
      <div className="space-y-5">
        <div className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[var(--radius-md)] bg-honey-soft text-honey-ink flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="predict" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-honey-ink">
                Predict and observe
              </span>
              <h2 className="font-display text-[20px] font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <div className="p-4 bg-surface-2 rounded-[var(--radius-md)] border border-line">
            <p className="font-body text-[16px] font-semibold text-ink leading-[1.45]">
              {config.prompt}
            </p>
          </div>

          {/* Prediction Choices */}
          <div className="space-y-3">
            <p className="font-body text-[14px] font-semibold text-muted">
              Step 1: Make your prediction
            </p>
            <div className="grid grid-cols-1 gap-2.5">
              {config.predictionChoices.map((choice) => {
                const isSelected = selectedPrediction === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={hasRevealedPrediction}
                    onClick={() => setSelectedPrediction(choice.id)}
                    className={`w-full text-left p-4 rounded-[var(--radius-md)] border-2 transition-colors cursor-pointer flex items-center justify-between gap-3 ui-focus-ring ${
                      isSelected
                        ? "bg-primary-soft border-primary text-ink font-bold"
                        : "bg-surface border-line text-ink hover:bg-surface-2"
                    } ${hasRevealedPrediction ? "opacity-75 cursor-default" : ""}`}
                  >
                    <span className="font-body text-[15px]">{choice.text}</span>
                    <span
                      aria-hidden="true"
                      className={`h-5 w-5 rounded-full border-2 shrink-0 flex items-center justify-center ${
                        isSelected ? "border-primary bg-primary" : "border-line bg-surface"
                      }`}
                    >
                      {isSelected ? <span className="h-2 w-2 rounded-full bg-surface" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {!hasRevealedPrediction && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={!selectedPrediction}
                onClick={() => setHasRevealedPrediction(true)}
                className="min-h-[48px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-40 ui-focus-ring"
              >
                Check prediction
              </button>
            </div>
          )}
        </div>

        {/* Revealed Observation & Simulation */}
        {hasRevealedPrediction && (
          <div className="space-y-5">
            <div className="p-5 md:p-6 bg-green-soft border border-green-line rounded-[28px] space-y-3">
              <div className="flex items-center gap-2 text-green-ink font-body font-bold text-[14px]">
                <ActivitySvgIcon kind="eye" />
                <span>What happened</span>
              </div>
              {chosenOption && (
                <p
                  data-testid="prediction-chosen-recap"
                  className="font-body text-[14px] font-semibold text-ink bg-surface rounded-[var(--radius-md)] px-3.5 py-2.5 border border-green-line"
                >
                  Your prediction: {chosenOption.text}
                </p>
              )}
              {chosenOption?.revealNote && (
                <p
                  data-testid="prediction-reveal-note"
                  className="font-body text-[15px] font-semibold text-ink leading-[1.45]"
                >
                  {chosenOption.revealNote}
                </p>
              )}
              <p className="font-body text-[15px] font-semibold text-ink">
                {config.observationReveal.expectedObservation}
              </p>
              <p className="font-body text-[14px] text-green-ink leading-[1.45]">
                {config.observationReveal.explanation}
              </p>
            </div>

            {config.simulation && (
              <div className="space-y-2">
                <div className="font-body text-[14px] font-semibold text-muted px-1">
                  Step 2: Try it in the model
                </div>
                {renderSimulation(config.simulation)}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() =>
                  onRespond({
                    choiceId: selectedPrediction ?? "",
                    verified: true,
                  })
                }
                className="min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
              >
                {isSubmitting ? "Saving…" : "Continue"}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- 4. GUIDED PRACTICE ACTIVITY ---
  if (config.type === "guided_practice") {
    const handleCheckGuided = () => {
      let isMet = false;
      let submittedVal = "";

      if (config.simulation?.simulationKind === "fraction_strip") {
        submittedVal = `${stripShaded}/${stripParts}`;
        isMet = submittedVal === config.targetCriteria.expectedValue;
      } else if (config.simulation?.simulationKind === "circuit_loop") {
        const isClosed =
          circuitSwitch === "closed" &&
          circuitWire &&
          (config.simulation.conductiveObject === "none" ||
            config.simulation.conductiveObject === "copper_key");
        submittedVal = isClosed ? "closed" : "open";
        isMet = submittedVal === config.targetCriteria.expectedValue;
      }

      if (isMet) {
        setGuidedFeedback({ type: "success", message: config.successFeedback });
        setGuidedSolved(true);
      } else {
        setGuidedFeedback({ type: "retry", message: config.retryFeedback });
        setGuidedSolved(false);
      }
    };

    return (
      <div className="space-y-5">
        <div className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[var(--radius-md)] bg-primary-soft text-primary-deep flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="challenge" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-primary-deep">
                Guided challenge
              </span>
              <h2 className="font-display text-[20px] font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <div className="p-4 bg-surface-2 rounded-[var(--radius-md)] border border-line">
            <p className="font-body text-[16px] font-semibold text-ink leading-[1.45]">
              {config.prompt}
            </p>
          </div>
        </div>

        {config.simulation && renderSimulation(config.simulation)}

        {guidedFeedback && (
          <div
            className={`p-5 rounded-[28px] border-2 transition-colors ${
              guidedFeedback.type === "success"
                ? "bg-green-soft border-green-line text-green-ink"
                : "bg-feedback-bg border-feedback-line text-orange-ink"
            }`}
          >
            <div className="flex items-center gap-2 font-body font-bold text-[14px] mb-1">
              <ActivitySvgIcon kind={guidedFeedback.type === "success" ? "ok" : "hint"} />
              <span>{guidedFeedback.type === "success" ? "Got it!" : "Not yet"}</span>
            </div>
            <p className="font-body text-[15px] text-ink leading-[1.45]">
              {guidedFeedback.message}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-surface rounded-[var(--radius-lg)] border border-line">
          <p className="font-body text-[14px] text-muted">
            {guidedSolved
              ? "Nice work. You can move to the next step."
              : "Adjust the model above to match the goal."}
          </p>

          {!guidedSolved ? (
            <button
              type="button"
              onClick={handleCheckGuided}
              className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer ui-focus-ring"
            >
              Check
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                let submittedVal = "";
                if (config.simulation?.simulationKind === "fraction_strip") {
                  submittedVal = `${stripShaded}/${stripParts}`;
                } else if (config.simulation?.simulationKind === "circuit_loop") {
                  submittedVal = "closed";
                }
                onRespond({ value: submittedVal });
              }}
              className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
            >
              {isSubmitting ? "Saving…" : "Continue"}
            </button>
          )}
        </div>
      </div>
    );
  }

  // --- 5. INDEPENDENT CHECK ACTIVITY ---
  if (config.type === "independent_check") {
    const isServerGraded = config.serverGraded === true;
    const isPendingMissChoice = Boolean(missChoiceFeedback && onMissChoice);
    const shownResult = isPendingMissChoice
      ? { isCorrect: false, explanation: missChoiceFeedback! }
      : isServerGraded
        ? serverResult
          ? { isCorrect: serverResult.isCorrect, explanation: serverResult.feedback }
          : null
        : checkResult;
    const isAnswered = isPendingMissChoice
      ? true
      : isServerGraded
        ? serverResult !== null
        : checkSubmitted;

    const handleCheckSubmit = () => {
      if (isServerGraded) {
        void onRespond({ answer: independentAnswer });
        return;
      }
      const isCorrect =
        independentAnswer.trim().toLowerCase() === config.correctAnswer.trim().toLowerCase();
      setCheckResult({
        isCorrect,
        explanation: config.explanation,
      });
      setCheckSubmitted(true);
    };

    return (
      <div className="space-y-5">
        <div className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[var(--radius-md)] bg-green-soft text-green-ink flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="check" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-green-ink">
                Check your understanding
              </span>
              <h2 className="font-display text-[20px] font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <div className="p-4 bg-surface-2 rounded-[var(--radius-md)] border border-line">
            <p className="font-body text-[16px] font-semibold text-ink leading-[1.45]">
              {config.prompt}
            </p>
          </div>

          {config.questionType === "choice" && config.choices && (
            <div className="grid grid-cols-1 gap-2.5">
              {config.choices.map((choice) => {
                const isSelected = independentAnswer === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={isAnswered || isSubmitting}
                    onClick={() => setIndependentAnswer(choice.id)}
                    className={`w-full text-left p-4 rounded-[var(--radius-md)] border-2 transition-colors cursor-pointer flex items-center justify-between gap-3 ui-focus-ring ${
                      isSelected
                        ? "bg-primary-soft border-primary text-ink font-bold"
                        : "bg-surface border-line text-ink hover:bg-surface-2"
                    } ${isAnswered ? "opacity-75 cursor-default" : ""}`}
                  >
                    <span className="font-body text-[15px]">{choice.text}</span>
                    <span
                      aria-hidden="true"
                      className={`h-5 w-5 rounded-full border-2 shrink-0 flex items-center justify-center ${
                        isSelected ? "border-primary bg-primary" : "border-line bg-surface"
                      }`}
                    >
                      {isSelected ? <span className="h-2 w-2 rounded-full bg-surface" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {config.questionType !== "choice" && (
            <div className="space-y-2">
              <label className="font-body text-[14px] font-semibold text-muted block">
                Your answer
              </label>
              <input
                type="text"
                disabled={isAnswered || isSubmitting}
                value={independentAnswer}
                onChange={(e) => setIndependentAnswer(e.target.value)}
                placeholder="Type a number, for example -3 or 3/4"
                className="w-full px-4 py-3 bg-surface-2 border-2 border-line rounded-[var(--radius-md)] font-body text-ink font-semibold text-[16px] focus:outline-hidden focus:border-primary tabular-nums"
              />
            </div>
          )}

          {!isAnswered && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={!independentAnswer.trim() || isSubmitting}
                onClick={handleCheckSubmit}
                className="min-h-[48px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-40 ui-focus-ring"
              >
                {isSubmitting ? "Checking…" : "Check"}
              </button>
            </div>
          )}
        </div>

        {isAnswered && shownResult && (
          <div className="space-y-4">
            <div
              className={`p-5 rounded-[28px] border-2 space-y-2.5 ${
                shownResult.isCorrect
                  ? "bg-green-soft border-green-line text-green-ink"
                  : "bg-feedback-bg border-feedback-line text-orange-ink"
              }`}
            >
              <div className="flex items-center gap-2 font-body font-bold text-[15px]">
                <ActivitySvgIcon kind={shownResult.isCorrect ? "ok" : "hint"} />
                <span>{shownResult.isCorrect ? "Got it!" : "Not yet"}</span>
              </div>
              <p className="font-body text-[15px] text-ink leading-[1.45]">
                {shownResult.explanation}
              </p>
              {feedbackNote && (
                <p
                  data-testid="feedback-note"
                  className="font-body text-[13px] text-muted font-semibold"
                >
                  {feedbackNote}
                </p>
              )}
            </div>

            {isPendingMissChoice ? (
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-try-again"
                  onClick={() => void onMissChoice?.("try_again")}
                  className="min-h-[44px] px-5 py-2.5 bg-surface hover:bg-surface-2 text-primary-deep border-2 border-line rounded-[var(--radius-md)] font-body text-[15px] font-bold transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  Let me try again
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-another-way"
                  onClick={() => void onMissChoice?.("another_way")}
                  className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  {isSubmitting ? "Preparing another way…" : "Show me another way"}
                </button>
              </div>
            ) : (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="check-continue-button"
                  onClick={() => {
                    if (isServerGraded) onContinue?.();
                    else void onRespond({ answer: independentAnswer });
                  }}
                  className="min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  {isFinalActivity ? <SparkIcon size={16} /> : null}
                  <span>
                    {isSubmitting ? "Saving…" : isFinalActivity ? "Finish lesson" : "Continue"}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // --- 6. STOPPING POINT ACTIVITY ---
  if (config.type === "stopping_point") {
    return (
      <div className="space-y-5">
        <div className="p-6 md:p-8 bg-surface rounded-[28px] border border-line space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-[var(--radius-md)] bg-orange-soft text-orange-ink flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="pause" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-orange-ink">
                Pause and review
              </span>
              <h2 className="font-display text-[20px] md:text-[22px] font-bold text-ink">
                {config.headline}
              </h2>
            </div>
          </div>

          <div className="p-5 rounded-[var(--radius-md)] border border-line bg-surface-2">
            <p className="whitespace-pre-line font-body text-[16px] text-ink leading-[1.5]">
              {config.body}
            </p>
          </div>

          {config.keyTakeaways && config.keyTakeaways.length > 0 && (
            <div className="p-5 bg-green-soft border border-green-line rounded-[var(--radius-md)] space-y-2.5">
              <div className="flex items-center gap-2 text-green-ink font-body font-bold text-[14px]">
                <ActivitySvgIcon kind="hint" />
                <span>Key ideas</span>
              </div>
              <ul className="space-y-2">
                {config.keyTakeaways.map((takeaway, idx) => (
                  <li
                    key={idx}
                    className="font-body text-[15px] font-medium text-ink flex items-start gap-2"
                  >
                    <span className="text-green-ink font-bold" aria-hidden="true">
                      •
                    </span>
                    <span>{takeaway}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="p-4 bg-surface-2 border border-line rounded-[var(--radius-md)] space-y-1">
            <div className="font-body text-[13px] font-semibold text-muted">What to do next</div>
            <p className="font-body text-[15px] font-semibold text-ink">{config.recommendation}</p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-3">
            {isFinalActivity && (
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="finish-for-today-button"
                onClick={() => onRespond({ acknowledged: true })}
                className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
              >
                {isSubmitting ? "Saving…" : "Finish for today"}
              </button>
            )}
            {!isFinalActivity && (
              <>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onRespond({ acknowledged: true, saveAndExit: true })}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-surface hover:bg-surface-2 text-primary-deep border-2 border-line rounded-[var(--radius-md)] font-body text-[15px] font-bold transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  Save and finish for now
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onRespond({ acknowledged: true })}
                  className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  {isSubmitting ? "Saving…" : "Continue"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- 7. NUMBER LINE ACTIVITY ---
  if (config.type === "number_line") {
    const isServerGraded = config.serverGraded !== false;
    const isPendingMissChoice = Boolean(missChoiceFeedback && onMissChoice);
    const shownResult = isPendingMissChoice
      ? { isCorrect: false, explanation: missChoiceFeedback! }
      : isServerGraded
        ? serverResult
          ? { isCorrect: serverResult.isCorrect, explanation: serverResult.feedback }
          : null
        : numberLineLocalResult;
    const isAnswered = isPendingMissChoice
      ? true
      : isServerGraded
        ? serverResult !== null
        : numberLineSubmitted;

    const handleNumberLineSubmit = () => {
      const answerToSend = numberLineAnswer.trim();
      if (isServerGraded) {
        void onRespond({
          position: numberLinePosition,
          answer: answerToSend,
          hops: numberLineHops,
        });
        return;
      }
      const isCorrect = answerToSend.toLowerCase() === config.correctAnswer.trim().toLowerCase();
      setNumberLineLocalResult({
        isCorrect,
        explanation: config.explanation,
      });
      setNumberLineSubmitted(true);
    };

    return (
      <div className="space-y-5">
        <div className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[var(--radius-md)] bg-primary-soft text-primary-deep flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="number_line" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-primary-deep">
                Number line
              </span>
              <h2 className="font-display text-[20px] font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <p className="font-body text-[15px] text-ink">{config.prompt}</p>
        </div>

        <SandboxElementRenderer
          block={{
            id: `${activity.id}-number-line`,
            type: "sandbox.number_line",
            props: {
              config,
              currentPosition: numberLinePosition,
              hops: numberLineHops,
              disabled: isAnswered || isSubmitting,
              onPositionChange: (pos, dir) => {
                setNumberLinePosition(pos);
                if (dir === "reset") {
                  setNumberLineHops([pos]);
                } else {
                  setNumberLineHops((prev) => [...prev, pos]);
                }
              },
            },
          }}
        />

        <div className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-4">
          <div className="p-4 bg-surface-2 rounded-[var(--radius-md)] border border-line">
            <p className="font-body text-[15px] font-semibold text-ink leading-[1.45]">
              {config.question ?? "What number did you land on?"}
            </p>
          </div>

          {config.questionType === "choice" && config.choices && (
            <div className="grid grid-cols-1 gap-2.5">
              {config.choices.map((choice) => {
                const isSelected = numberLineAnswer === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={isAnswered || isSubmitting}
                    onClick={() => setNumberLineAnswer(choice.id)}
                    className={`w-full text-left p-4 rounded-[var(--radius-md)] border-2 transition-colors cursor-pointer flex items-center justify-between gap-3 ui-focus-ring ${
                      isSelected
                        ? "bg-primary-soft border-primary text-ink font-bold"
                        : "bg-surface border-line text-ink hover:bg-surface-2"
                    } ${isAnswered ? "opacity-75 cursor-default" : ""}`}
                  >
                    <span className="font-body text-[15px]">{choice.text}</span>
                    <span
                      aria-hidden="true"
                      className={`h-5 w-5 rounded-full border-2 shrink-0 flex items-center justify-center ${
                        isSelected ? "border-primary bg-primary" : "border-line bg-surface"
                      }`}
                    >
                      {isSelected ? <span className="h-2 w-2 rounded-full bg-surface" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {config.questionType !== "choice" && (
            <div className="space-y-2">
              <label className="font-body text-[14px] font-semibold text-muted block">
                Your answer
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  data-testid="number-line-answer-input"
                  disabled={isAnswered || isSubmitting}
                  value={numberLineAnswer}
                  onChange={(e) => setNumberLineAnswer(e.target.value)}
                  placeholder="Type a number, for example 2 or -3"
                  className="w-full px-4 py-3 bg-surface-2 border-2 border-line rounded-[var(--radius-md)] font-body text-ink font-semibold text-[16px] focus:outline-hidden focus:border-primary tabular-nums"
                />
                <button
                  type="button"
                  disabled={isAnswered || isSubmitting}
                  onClick={() => setNumberLineAnswer(String(numberLinePosition))}
                  data-testid="number-line-use-position-button"
                  className="px-3.5 py-2 bg-surface hover:bg-surface-2 text-primary-deep border-2 border-line rounded-[var(--radius-md)] font-body text-[14px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-40 ui-focus-ring tabular-nums"
                  title="Fill in the number where you currently landed"
                >
                  Use {numberLinePosition}
                </button>
              </div>
            </div>
          )}

          {!isAnswered && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="number-line-submit"
                disabled={!numberLineAnswer.trim() || isSubmitting}
                onClick={handleNumberLineSubmit}
                className="min-h-[48px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-40 ui-focus-ring"
              >
                {isSubmitting ? "Checking…" : "Check"}
              </button>
            </div>
          )}
        </div>

        {isAnswered && shownResult && (
          <div className="space-y-4">
            <div
              className={`p-5 rounded-[28px] border-2 space-y-2.5 ${
                shownResult.isCorrect
                  ? "bg-green-soft border-green-line text-green-ink"
                  : "bg-feedback-bg border-feedback-line text-orange-ink"
              }`}
            >
              <div className="flex items-center gap-2 font-body font-bold text-[15px]">
                <ActivitySvgIcon kind={shownResult.isCorrect ? "ok" : "hint"} />
                <span>{shownResult.isCorrect ? "Got it!" : "Not yet"}</span>
              </div>
              <p className="font-body text-[15px] text-ink leading-[1.45]">
                {shownResult.explanation}
              </p>
              {feedbackNote && (
                <p
                  data-testid="feedback-note"
                  className="font-body text-[13px] text-muted font-semibold"
                >
                  {feedbackNote}
                </p>
              )}
            </div>

            {isPendingMissChoice ? (
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-try-again"
                  onClick={() => void onMissChoice?.("try_again")}
                  className="min-h-[44px] px-5 py-2.5 bg-surface hover:bg-surface-2 text-primary-deep border-2 border-line rounded-[var(--radius-md)] font-body text-[15px] font-bold transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  Let me try again
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-another-way"
                  onClick={() => void onMissChoice?.("another_way")}
                  className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  {isSubmitting ? "Preparing another way…" : "Show me another way"}
                </button>
              </div>
            ) : (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="check-continue-button"
                  onClick={() => {
                    if (isServerGraded) onContinue?.();
                    else void onRespond({ answer: numberLineAnswer, position: numberLinePosition });
                  }}
                  className="min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  {isFinalActivity ? <SparkIcon size={16} /> : null}
                  <span>
                    {isSubmitting ? "Saving…" : isFinalActivity ? "Finish lesson" : "Continue"}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // --- 8. SORTING ACTIVITY ---
  if (config.type === "sorting") {
    const isServerGraded = config.serverGraded !== false;
    const isPendingMissChoice = Boolean(missChoiceFeedback);
    const isAnswered = Boolean(serverResult) || isPendingMissChoice;
    const shownResult = serverResult
      ? { isCorrect: serverResult.isCorrect, explanation: serverResult.feedback }
      : isPendingMissChoice
        ? { isCorrect: false, explanation: missChoiceFeedback! }
        : null;

    const allPlaced = Object.keys(sortingPlacements).length === config.items.length;

    const handleSortingSubmit = () => {
      if (!allPlaced || isSubmitting) return;
      void onRespond({ mapping: sortingPlacements });
    };

    return (
      <div className="space-y-5" data-testid="sorting-activity-renderer">
        <div className="p-5 md:p-6 bg-surface rounded-[28px] border border-line space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[var(--radius-md)] bg-green-soft text-green-ink flex items-center justify-center shrink-0">
              <ActivitySvgIcon kind="sorting" />
            </span>
            <div>
              <span className="block font-body text-[13px] font-semibold text-green-ink">
                Sort into groups
              </span>
              <h2 className="font-display text-[20px] font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <p className="font-body text-[15px] text-ink">{config.prompt}</p>
          {config.instruction && (
            <p className="font-body text-[14px] text-muted">{config.instruction}</p>
          )}
        </div>

        <SandboxElementRenderer
          block={{
            id: `${activity.id}-sorting`,
            type: "sandbox.sorting",
            props: {
              config,
              placements: sortingPlacements,
              onPlacementsChange: handleSortingPlacementsChange,
              disabled: isAnswered || isSubmitting,
            },
          }}
        />

        {!isAnswered && (
          <div className="flex justify-end p-4 bg-surface rounded-[var(--radius-lg)] border border-line">
            <button
              type="button"
              data-testid="sorting-submit-button"
              disabled={!allPlaced || isSubmitting}
              onClick={handleSortingSubmit}
              className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-40 ui-focus-ring"
            >
              {isSubmitting ? "Checking…" : "Check"}
            </button>
          </div>
        )}

        {isAnswered && shownResult && (
          <div className="space-y-4" data-testid="sorting-result-banner">
            <div
              className={`p-5 rounded-[28px] border-2 space-y-2.5 ${
                shownResult.isCorrect
                  ? "bg-green-soft border-green-line text-green-ink"
                  : "bg-feedback-bg border-feedback-line text-orange-ink"
              }`}
            >
              <div className="flex items-center gap-2 font-body font-bold text-[15px]">
                <ActivitySvgIcon kind={shownResult.isCorrect ? "ok" : "hint"} />
                <span>{shownResult.isCorrect ? "Got it!" : "Not yet"}</span>
              </div>
              <p className="font-body text-[15px] text-ink leading-[1.45]">
                {shownResult.explanation}
              </p>
              {feedbackNote && (
                <p
                  data-testid="feedback-note"
                  className="font-body text-[13px] text-muted font-semibold"
                >
                  {feedbackNote}
                </p>
              )}
            </div>

            {isPendingMissChoice ? (
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-try-again"
                  onClick={() => void onMissChoice?.("try_again")}
                  className="min-h-[44px] px-5 py-2.5 bg-surface hover:bg-surface-2 text-primary-deep border-2 border-line rounded-[var(--radius-md)] font-body text-[15px] font-bold transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  Let me try again
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-another-way"
                  onClick={() => void onMissChoice?.("another_way")}
                  className="min-h-[44px] px-5 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  {isSubmitting ? "Preparing another way…" : "Show me another way"}
                </button>
              </div>
            ) : (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="check-continue-button"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      try {
                        sessionStorage.removeItem(`gaps_sorting_${activity.id}`);
                      } catch {
                        // ignore
                      }
                    }
                    if (isServerGraded) onContinue?.();
                    else void onRespond({ mapping: sortingPlacements });
                  }}
                  className="min-h-[48px] px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-[var(--radius-md)] font-body text-[15px] font-bold ui-btn-primary transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ui-focus-ring"
                >
                  {isFinalActivity ? <SparkIcon size={16} /> : null}
                  <span>
                    {isSubmitting ? "Saving…" : isFinalActivity ? "Finish lesson" : "Continue"}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
}
