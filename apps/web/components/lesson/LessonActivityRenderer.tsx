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
import { FractionStripWidget } from "./FractionStripWidget";
import { CircuitSimulatorWidget } from "./CircuitSimulatorWidget";
import { NumberLineWidget } from "./NumberLineWidget";
import { SortingWidget } from "./SortingWidget";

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

  // Render Simulation Widget Helper
  const renderSimulation = (sim: SimulationConfig) => {
    if (sim.simulationKind === "fraction_strip") {
      return (
        <FractionStripWidget
          config={sim as FractionStripSimulation}
          currentParts={stripParts}
          currentShaded={stripShaded}
          onChangeParts={setStripParts}
          onChangeShaded={setStripShaded}
        />
      );
    }
    if (sim.simulationKind === "circuit_loop") {
      return (
        <CircuitSimulatorWidget
          config={sim as CircuitSimulation}
          switchState={circuitSwitch}
          wireConnected={circuitWire}
          onToggleSwitch={() => setCircuitSwitch((prev) => (prev === "open" ? "closed" : "open"))}
          onToggleWire={() => setCircuitWire((prev) => !prev)}
        />
      );
    }
    if (sim.simulationKind === "number_line") {
      return (
        <NumberLineWidget
          config={sim as NumberLineSimulation}
          currentPosition={numberLinePosition}
          hops={numberLineHops}
          onPositionChange={(pos, dir) => {
            setNumberLinePosition(pos);
            if (dir === "reset") {
              setNumberLineHops([pos]);
            } else {
              setNumberLineHops((prev) => [...prev, pos]);
            }
          }}
        />
      );
    }
    return null;
  };

  // --- 1. INTRO ACTIVITY ---
  if (config.type === "intro") {
    return (
      <div className="space-y-6">
        <div className="p-8 bg-surface rounded-3xl border border-line shadow-xs space-y-6">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center text-xl font-black">
              📖
            </span>
            <div>
              <span className="text-2xs font-extrabold text-primary uppercase tracking-wider">
                Concept Introduction
              </span>
              <h2 className="font-display text-xl font-bold text-ink">{config.headline}</h2>
            </div>
          </div>

          <div className="prose prose-sm text-ink/90 leading-relaxed font-medium bg-surface-2/40 p-6 rounded-2xl border border-line">
            <p className="whitespace-pre-line text-sm sm:text-base">{config.body}</p>
          </div>

          {config.hookQuestion && (
            <div className="p-5 bg-honey-soft border border-honey-lip rounded-2xl space-y-2">
              <div className="flex items-center gap-2 text-honey-ink font-extrabold text-xs">
                <span>🤔</span>
                <span className="uppercase tracking-wider">Think About This</span>
              </div>
              <p className="text-sm font-bold text-ink">{config.hookQuestion}</p>
            </div>
          )}

          <div className="pt-4 flex justify-end">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onRespond({ acknowledged: true })}
              className="px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>
                {isSubmitting ? "Saving..." : isFinalActivity ? "Finish Lesson" : "Let's Explore"}
              </span>
              <span>→</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- 2. INTERACTIVE MANIPULATION ACTIVITY ---
  if (config.type === "interactive_manipulation") {
    return (
      <div className="space-y-6">
        <div className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-sky text-primary flex items-center justify-center text-xl font-black">
              🔬
            </span>
            <div>
              <span className="text-2xs font-extrabold text-primary uppercase tracking-wider">
                Interactive Exploration
              </span>
              <h2 className="font-display text-lg font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <p className="text-sm text-muted font-medium">{activity.instructions}</p>
        </div>

        {renderSimulation(config.simulation)}

        <div className="flex items-center justify-between p-4 bg-surface rounded-2xl border border-line">
          <p className="text-xs text-muted font-medium">
            Explore freely! Once you have manipulated the model, continue to the next activity.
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
            className="px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <span>{isSubmitting ? "Saving..." : "Next Step"}</span>
            <span>→</span>
          </button>
        </div>
      </div>
    );
  }

  // --- 3. PREDICT AND OBSERVE ACTIVITY ---
  if (config.type === "predict_and_observe") {
    const chosenOption = config.predictionChoices.find((c) => c.id === selectedPrediction) ?? null;
    return (
      <div className="space-y-6">
        <div className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-honey-soft text-honey-ink flex items-center justify-center text-xl font-black">
              🔮
            </span>
            <div>
              <span className="text-2xs font-extrabold text-honey-ink uppercase tracking-wider">
                Predict & Observe
              </span>
              <h2 className="font-display text-lg font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <div className="p-4 bg-surface-2/40 rounded-2xl border border-line">
            <p className="text-sm font-bold text-ink leading-relaxed">{config.prompt}</p>
          </div>

          {/* Prediction Choices */}
          <div className="space-y-3">
            <p className="text-xs font-extrabold text-muted uppercase tracking-wider">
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
                    className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? "bg-primary/10 border-primary text-primary font-bold shadow-xs"
                        : "bg-surface border-line text-ink hover:bg-surface-2"
                    } ${hasRevealedPrediction ? "opacity-75 cursor-default" : ""}`}
                  >
                    <span className="text-sm">{choice.text}</span>
                    <span className="text-xs font-bold text-muted">
                      {isSelected ? "● Selected" : "○"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {!hasRevealedPrediction && (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={!selectedPrediction}
                onClick={() => setHasRevealedPrediction(true)}
                className="px-6 py-2.5 bg-orange-ink hover:bg-ink text-white rounded-xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <span>Test Prediction & Observe</span>
                <span>⚡</span>
              </button>
            </div>
          )}
        </div>

        {/* Revealed Observation & Simulation */}
        {hasRevealedPrediction && (
          <div className="space-y-6 animate-fade-in">
            <div className="p-6 bg-green-soft border border-green-line rounded-3xl space-y-3">
              <div className="flex items-center gap-2 text-green-ink font-black text-xs uppercase tracking-wider">
                <span>👁️</span>
                <span>Observation & Why It Happens</span>
              </div>
              {chosenOption && (
                <p
                  data-testid="prediction-chosen-recap"
                  className="text-xs font-bold text-ink bg-surface rounded-xl px-3 py-2 border border-green-line"
                >
                  Your prediction: {chosenOption.text}
                </p>
              )}
              {chosenOption?.revealNote && (
                <p
                  data-testid="prediction-reveal-note"
                  className="text-sm font-bold text-ink leading-relaxed"
                >
                  {chosenOption.revealNote}
                </p>
              )}
              <p className="text-sm font-bold text-ink">
                {config.observationReveal.expectedObservation}
              </p>
              <p className="text-xs font-medium text-green-ink leading-relaxed">
                {config.observationReveal.explanation}
              </p>
            </div>

            {config.simulation && (
              <div className="space-y-2">
                <div className="text-xs font-extrabold text-muted uppercase tracking-wider px-2">
                  Step 2: Verify hands-on in the simulator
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
                className="px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>{isSubmitting ? "Submitting..." : "Continue to Next Activity"}</span>
                <span>→</span>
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
      <div className="space-y-6">
        <div className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-primary-soft text-primary flex items-center justify-center text-xl font-black">
              🎯
            </span>
            <div>
              <span className="text-2xs font-extrabold text-primary uppercase tracking-wider">
                Guided Challenge
              </span>
              <h2 className="font-display text-lg font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <div className="p-4 bg-surface-2/40 rounded-2xl border border-line">
            <p className="text-sm font-bold text-ink leading-relaxed">{config.prompt}</p>
          </div>
        </div>

        {config.simulation && renderSimulation(config.simulation)}

        {guidedFeedback && (
          <div
            className={`p-5 rounded-2xl border transition-all ${
              guidedFeedback.type === "success"
                ? "bg-green-soft border-green-line text-green-ink"
                : "bg-feedback-bg border-feedback-line text-orange-ink"
            }`}
          >
            <div className="flex items-center gap-2 font-black text-xs uppercase tracking-wider mb-1">
              <span>{guidedFeedback.type === "success" ? "🎉" : "💡"}</span>
              <span>{guidedFeedback.type === "success" ? "Goal Achieved!" : "Try Adjusting"}</span>
            </div>
            <p className="text-xs sm:text-sm font-medium leading-relaxed">
              {guidedFeedback.message}
            </p>
          </div>
        )}

        <div className="flex items-center justify-between p-4 bg-surface rounded-2xl border border-line">
          <p className="text-xs text-muted font-medium">
            {guidedSolved
              ? "Great job! Ready to proceed to the next step."
              : "Adjust the controls above to match the target criteria."}
          </p>

          {!guidedSolved ? (
            <button
              type="button"
              onClick={handleCheckGuided}
              className="px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold shadow-xs transition-colors cursor-pointer"
            >
              Check Solution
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
              className="px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>{isSubmitting ? "Proceeding..." : "Continue"}</span>
              <span>→</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // --- 5. INDEPENDENT CHECK ACTIVITY ---
  if (config.type === "independent_check") {
    // Server-graded checks never receive the answer: the response is sent first
    // and the result comes back from the server.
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
      <div className="space-y-6">
        <div className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-green-soft text-green-ink flex items-center justify-center text-xl font-black">
              ✍️
            </span>
            <div>
              <span className="text-2xs font-extrabold text-green-ink uppercase tracking-wider">
                Independent Check
              </span>
              <h2 className="font-display text-lg font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <div className="p-5 bg-surface-2/40 rounded-2xl border border-line">
            <p className="text-sm sm:text-base font-bold text-ink leading-relaxed">
              {config.prompt}
            </p>
          </div>

          {/* Choices or Input Field */}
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
                    className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? "bg-primary/10 border-primary text-primary font-bold shadow-xs"
                        : "bg-surface border-line text-ink hover:bg-surface-2"
                    } ${isAnswered ? "opacity-75 cursor-default" : ""}`}
                  >
                    <span className="text-sm">{choice.text}</span>
                    <span className="text-xs font-bold text-muted">
                      {isSelected ? "● Selected" : "○"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {config.questionType !== "choice" && (
            <div className="space-y-2">
              <label className="text-xs font-extrabold text-muted uppercase tracking-wider block">
                Your Answer
              </label>
              <input
                type="text"
                disabled={isAnswered || isSubmitting}
                value={independentAnswer}
                onChange={(e) => setIndependentAnswer(e.target.value)}
                placeholder="Type a number, e.g. -3 or 3/4"
                className="w-full px-4 py-3 bg-surface-2 border border-line rounded-xl text-ink font-bold text-base focus:outline-hidden focus:border-primary"
              />
            </div>
          )}

          {!isAnswered && (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={!independentAnswer.trim() || isSubmitting}
                onClick={handleCheckSubmit}
                className="px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-40"
              >
                {isSubmitting ? "Checking..." : "Submit Answer"}
              </button>
            </div>
          )}
        </div>

        {isAnswered && shownResult && (
          <div className="space-y-6 animate-fade-in">
            <div
              className={`p-6 rounded-3xl border space-y-3 ${
                shownResult.isCorrect
                  ? "bg-green-soft border-green-line text-green-ink"
                  : "bg-feedback-bg border-feedback-line text-orange-ink"
              }`}
            >
              <div className="flex items-center gap-2 font-black text-xs uppercase tracking-wider">
                <span>{shownResult.isCorrect ? "✅" : "💡"}</span>
                <span>
                  {shownResult.isCorrect ? "Correct Response!" : "Good Try — Learning Opportunity"}
                </span>
              </div>
              <p className="text-sm font-medium leading-relaxed">{shownResult.explanation}</p>
              {feedbackNote && (
                <p data-testid="feedback-note" className="text-2xs font-bold opacity-70">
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
                  className="px-5 py-3 bg-surface hover:bg-surface-2 text-ink border border-line rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  Let me try again
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-another-way"
                  onClick={() => void onMissChoice?.("another_way")}
                  className="px-5 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? "Preparing another way..." : "Show me another way"}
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
                  className="px-6 py-3 bg-green-ink hover:bg-ink text-white rounded-2xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {isSubmitting
                      ? "Submitting..."
                      : isFinalActivity
                        ? "Complete Lesson & Collect Sparks"
                        : isServerGraded
                          ? "Continue"
                          : "Submit & Continue"}
                  </span>
                  <span>{isFinalActivity ? "✨" : "→"}</span>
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
      <div className="space-y-6">
        <div className="p-8 bg-surface rounded-3xl border border-line shadow-xs space-y-6">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-2xl bg-orange-soft text-orange-ink flex items-center justify-center text-2xl font-black">
              🛑
            </span>
            <div>
              <span className="text-2xs font-extrabold text-orange-ink uppercase tracking-wider">
                Support & Reflection
              </span>
              <h2 className="font-display text-xl font-bold text-ink">{config.headline}</h2>
            </div>
          </div>

          <div className="prose prose-sm text-ink/90 leading-relaxed font-medium bg-surface-2/40 p-6 rounded-2xl border border-line">
            <p className="whitespace-pre-line text-sm sm:text-base">{config.body}</p>
          </div>

          {config.keyTakeaways && config.keyTakeaways.length > 0 && (
            <div className="p-5 bg-green-soft border border-green-line rounded-2xl space-y-3">
              <div className="flex items-center gap-2 text-green-ink font-black text-xs uppercase tracking-wider">
                <span>💡</span>
                <span>Key Takeaways</span>
              </div>
              <ul className="space-y-2">
                {config.keyTakeaways.map((takeaway, idx) => (
                  <li
                    key={idx}
                    className="text-xs sm:text-sm font-bold text-ink flex items-start gap-2"
                  >
                    <span className="text-green-ink font-black">•</span>
                    <span>{takeaway}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="p-5 bg-surface-2/60 border border-line rounded-2xl space-y-1">
            <div className="text-2xs font-black uppercase tracking-wider text-muted">
              Recommendation
            </div>
            <p className="text-xs sm:text-sm font-bold text-ink">{config.recommendation}</p>
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-end gap-3">
            {isFinalActivity && (
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="finish-for-today-button"
                onClick={() => onRespond({ acknowledged: true })}
                className="w-full sm:w-auto px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? "Saving..." : "Finish for Today"}
              </button>
            )}
            {!isFinalActivity && (
              <>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onRespond({ acknowledged: true, saveAndExit: true })}
                  className="w-full sm:w-auto px-6 py-3 bg-surface-2 hover:bg-line text-ink border border-line rounded-2xl text-sm font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  Save & Finish for Now
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onRespond({ acknowledged: true })}
                  className="w-full sm:w-auto px-6 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span>{isSubmitting ? "Proceeding..." : "Acknowledge & Continue"}</span>
                  <span>→</span>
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
      <div className="space-y-6">
        <div className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-primary-soft text-primary flex items-center justify-center text-xl font-black">
              📏
            </span>
            <div>
              <span className="text-2xs font-extrabold text-primary uppercase tracking-wider">
                Number Line Exploration
              </span>
              <h2 className="font-display text-lg font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <p className="text-sm text-ink/90 font-medium">{config.prompt}</p>
        </div>

        {/* Interactive Number Line Component */}
        <NumberLineWidget
          config={config}
          currentPosition={numberLinePosition}
          hops={numberLineHops}
          disabled={isAnswered || isSubmitting}
          onPositionChange={(pos, dir) => {
            setNumberLinePosition(pos);
            if (dir === "reset") {
              setNumberLineHops([pos]);
            } else {
              setNumberLineHops((prev) => [...prev, pos]);
            }
          }}
        />

        {/* Question and Answer Section */}
        <div className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-5">
          <div className="p-4 bg-surface-2/60 rounded-2xl border border-line">
            <p className="text-sm font-bold text-ink leading-relaxed">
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
                    className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? "bg-primary/10 border-primary text-primary font-bold shadow-xs"
                        : "bg-surface border-line text-ink hover:bg-surface-2"
                    } ${isAnswered ? "opacity-75 cursor-default" : ""}`}
                  >
                    <span className="text-sm">{choice.text}</span>
                    <span className="text-xs font-bold text-muted">
                      {isSelected ? "● Selected" : "○"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {config.questionType !== "choice" && (
            <div className="space-y-2">
              <label className="text-xs font-extrabold text-muted uppercase tracking-wider block">
                Your Answer
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  data-testid="number-line-answer-input"
                  disabled={isAnswered || isSubmitting}
                  value={numberLineAnswer}
                  onChange={(e) => setNumberLineAnswer(e.target.value)}
                  placeholder="Type an integer, e.g. 2 or -3"
                  className="w-full px-4 py-3 bg-surface-2 border border-line rounded-xl text-ink font-bold text-base focus:outline-hidden focus:border-primary"
                />
                <button
                  type="button"
                  disabled={isAnswered || isSubmitting}
                  onClick={() => setNumberLineAnswer(String(numberLinePosition))}
                  data-testid="number-line-use-position-button"
                  className="px-3.5 py-2 bg-surface hover:bg-surface-2 text-ink border border-line rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-40"
                  title="Fill in the number where you currently landed"
                >
                  Use {numberLinePosition}
                </button>
              </div>
            </div>
          )}

          {!isAnswered && (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                data-testid="number-line-submit"
                disabled={!numberLineAnswer.trim() || isSubmitting}
                onClick={handleNumberLineSubmit}
                className="px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-40"
              >
                {isSubmitting ? "Checking..." : "Submit Answer"}
              </button>
            </div>
          )}
        </div>

        {/* Server Result / Miss Choice / Explanation */}
        {isAnswered && shownResult && (
          <div className="space-y-6 animate-fade-in">
            <div
              className={`p-6 rounded-3xl border space-y-3 ${
                shownResult.isCorrect
                  ? "bg-green-soft border-green-line text-green-ink"
                  : "bg-feedback-bg border-feedback-line text-orange-ink"
              }`}
            >
              <div className="flex items-center gap-2 font-black text-xs uppercase tracking-wider">
                <span>{shownResult.isCorrect ? "✅" : "💡"}</span>
                <span>
                  {shownResult.isCorrect ? "Correct Response!" : "Good Try — Learning Opportunity"}
                </span>
              </div>
              <p className="text-sm font-medium leading-relaxed">{shownResult.explanation}</p>
              {feedbackNote && (
                <p data-testid="feedback-note" className="text-2xs font-bold opacity-70">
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
                  className="px-5 py-3 bg-surface hover:bg-surface-2 text-ink border border-line rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  Let me try again
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-another-way"
                  onClick={() => void onMissChoice?.("another_way")}
                  className="px-5 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? "Preparing another way..." : "Show me another way"}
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
                  className="px-6 py-3 bg-green-ink hover:bg-ink text-white rounded-2xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {isSubmitting
                      ? "Submitting..."
                      : isFinalActivity
                        ? "Complete Lesson & Collect Sparks"
                        : isServerGraded
                          ? "Continue"
                          : "Submit & Continue"}
                  </span>
                  <span>{isFinalActivity ? "✨" : "→"}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // --- 6. SORTING ACTIVITY ---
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
      <div className="space-y-6" data-testid="sorting-activity-renderer">
        {/* Activity Header */}
        <div className="p-6 bg-surface rounded-3xl border border-line shadow-xs space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-green-soft text-green-ink flex items-center justify-center text-xl font-black">
              🧩
            </span>
            <div>
              <span className="text-2xs font-extrabold text-green-ink uppercase tracking-wider">
                Classification & Sorting
              </span>
              <h2 className="font-display text-lg font-bold text-ink">{activity.title}</h2>
            </div>
          </div>

          <p className="text-sm text-ink/90 font-medium">{config.prompt}</p>
          {config.instruction && <p className="text-xs text-muted">{config.instruction}</p>}
        </div>

        {/* Interactive Sorting Component */}
        <SortingWidget
          config={config}
          placements={sortingPlacements}
          onPlacementsChange={handleSortingPlacementsChange}
          disabled={isAnswered || isSubmitting}
        />

        {/* Submission Button Section */}
        {!isAnswered && (
          <div className="flex justify-end p-4 bg-surface rounded-2xl border border-line shadow-2xs">
            <button
              type="button"
              data-testid="sorting-submit-button"
              disabled={!allPlaced || isSubmitting}
              onClick={handleSortingSubmit}
              className="px-6 py-2.5 bg-primary hover:bg-primary-deep text-white rounded-xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-40 min-h-[44px] flex items-center gap-2"
            >
              <span>{isSubmitting ? "Checking..." : "Submit Placements"}</span>
              <span>→</span>
            </button>
          </div>
        )}

        {/* Server Result / Miss Choice / Explanation */}
        {isAnswered && shownResult && (
          <div className="space-y-6 animate-fade-in" data-testid="sorting-result-banner">
            <div
              className={`p-6 rounded-3xl border space-y-3 ${
                shownResult.isCorrect
                  ? "bg-green-soft border-green-line text-green-ink"
                  : "bg-feedback-bg border-feedback-line text-orange-ink"
              }`}
            >
              <div className="flex items-center gap-2 font-black text-xs uppercase tracking-wider">
                <span>{shownResult.isCorrect ? "✅" : "💡"}</span>
                <span>
                  {shownResult.isCorrect ? "Correct Classification!" : "Reconsider Your Placements"}
                </span>
              </div>
              <p className="text-sm font-medium leading-relaxed">{shownResult.explanation}</p>
              {feedbackNote && (
                <p data-testid="feedback-note" className="text-2xs font-bold opacity-70">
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
                  className="px-5 py-3 bg-surface hover:bg-surface-2 text-ink border border-line rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50 min-h-[44px]"
                >
                  Let me try again
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  data-testid="miss-choice-another-way"
                  onClick={() => void onMissChoice?.("another_way")}
                  className="px-5 py-3 bg-primary hover:bg-primary-deep text-white rounded-2xl text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50 min-h-[44px]"
                >
                  {isSubmitting ? "Preparing another way..." : "Show me another way"}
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
                  className="px-6 py-3 bg-green-ink hover:bg-ink text-white rounded-2xl text-sm font-bold shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                >
                  <span>
                    {isSubmitting
                      ? "Submitting..."
                      : isFinalActivity
                        ? "Complete Lesson & Collect Sparks"
                        : isServerGraded
                          ? "Continue"
                          : "Submit & Continue"}
                  </span>
                  <span>{isFinalActivity ? "✨" : "→"}</span>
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
