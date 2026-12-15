import {
  ALL_COMPONENT_IDS,
  type ComponentId,
  type ComponentSpec,
  type PlannableComponentId,
} from "@gaps/contracts/intel";
import type { RegisteredComponent } from "./types";

import { entry as breakOffer } from "./components/break.offer";
import { entry as buttonDispute } from "./components/button.dispute";
import { entry as celebrateMoment } from "./components/celebrate.moment";
import { entry as explainCard } from "./components/explain.card";
import { entry as explainRefutation } from "./components/explain.refutation";
import { entry as explainRephrase } from "./components/explain.rephrase";
import { entry as feedbackPanel } from "./components/feedback.panel";
import { entry as gameBoss } from "./components/game.boss";
import { entry as gameQuestSlot } from "./components/game.quest_slot";
import { entry as goalBanner } from "./components/goal.banner";
import { entry as helpRow } from "./components/help.row";
import { entry as hintCard } from "./components/hint.card";
import { entry as inputChoice } from "./components/input.choice";
import { entry as inputCloze } from "./components/input.cloze";
import { entry as inputComparison } from "./components/input.comparison";
import { entry as inputDecimal } from "./components/input.decimal";
import { entry as inputFraction } from "./components/input.fraction";
import { entry as inputMatch } from "./components/input.match";
import { entry as inputMultiSelect } from "./components/input.multi_select";
import { entry as inputNumber } from "./components/input.number";
import { entry as inputOrder } from "./components/input.order";
import { entry as inputQuantity } from "./components/input.quantity";
import { entry as inputTextReader } from "./components/input.text_reader";
import { entry as inputExemplarCompare } from "./components/input.exemplar_compare";
import { entry as inputAnswerReason } from "./components/input.answer_reason";
import { entry as methodChecklistPlan } from "./components/method.checklist_plan";
import { entry as methodOffAppTask } from "./components/method.off_app_task";
import { entry as itemCard } from "./components/item.card";
import { entry as labelAiMade } from "./components/label.ai_made";
import { entry as mediaImage } from "./components/media.image";
import { entry as nudgeToast } from "./components/nudge.toast";
import { entry as progressDots } from "./components/progress.dots";
import { entry as reflectConfidence } from "./components/reflect.confidence";
import { entry as reflectHelpedMost } from "./components/reflect.helped_most";
import { entry as summaryCard } from "./components/summary.card";
import { entry as textFrame } from "./components/text.frame";
import { entry as tutorChat } from "./components/tutor.chat";
import { entry as visualAreaModel } from "./components/visual.area_model";
import { entry as visualBarChart } from "./components/visual.bar_chart";
import { entry as visualFlow } from "./components/visual.flow";
import { entry as visualFractionBar } from "./components/visual.fraction_bar";
import { entry as visualNumberLine } from "./components/visual.number_line";
import { entry as visualTable } from "./components/visual.table";
import { entry as visualTimeline } from "./components/visual.timeline";
import { entry as workedExampleStepper } from "./components/worked_example.stepper";

const ENTRIES_LIST: readonly RegisteredComponent<unknown>[] = [
  textFrame as RegisteredComponent<unknown>,
  goalBanner as RegisteredComponent<unknown>,
  itemCard as RegisteredComponent<unknown>,
  visualFractionBar as RegisteredComponent<unknown>,
  visualNumberLine as RegisteredComponent<unknown>,
  visualAreaModel as RegisteredComponent<unknown>,
  visualTable as RegisteredComponent<unknown>,
  visualBarChart as RegisteredComponent<unknown>,
  visualTimeline as RegisteredComponent<unknown>,
  visualFlow as RegisteredComponent<unknown>,
  mediaImage as RegisteredComponent<unknown>,
  explainCard as RegisteredComponent<unknown>,
  explainRephrase as RegisteredComponent<unknown>,
  explainRefutation as RegisteredComponent<unknown>,
  hintCard as RegisteredComponent<unknown>,
  workedExampleStepper as RegisteredComponent<unknown>,
  reflectConfidence as RegisteredComponent<unknown>,
  reflectHelpedMost as RegisteredComponent<unknown>,
  celebrateMoment as RegisteredComponent<unknown>,
  nudgeToast as RegisteredComponent<unknown>,
  breakOffer as RegisteredComponent<unknown>,
  summaryCard as RegisteredComponent<unknown>,
  inputNumber as RegisteredComponent<unknown>,
  inputFraction as RegisteredComponent<unknown>,
  inputDecimal as RegisteredComponent<unknown>,
  inputComparison as RegisteredComponent<unknown>,
  inputChoice as RegisteredComponent<unknown>,
  inputMultiSelect as RegisteredComponent<unknown>,
  inputOrder as RegisteredComponent<unknown>,
  inputMatch as RegisteredComponent<unknown>,
  inputCloze as RegisteredComponent<unknown>,
  inputQuantity as RegisteredComponent<unknown>,
  inputTextReader as RegisteredComponent<unknown>,
  inputExemplarCompare as RegisteredComponent<unknown>,
  inputAnswerReason as RegisteredComponent<unknown>,
  methodChecklistPlan as RegisteredComponent<unknown>,
  methodOffAppTask as RegisteredComponent<unknown>,
  feedbackPanel as RegisteredComponent<unknown>,
  progressDots as RegisteredComponent<unknown>,
  labelAiMade as RegisteredComponent<unknown>,
  buttonDispute as RegisteredComponent<unknown>,
  gameQuestSlot as RegisteredComponent<unknown>,
  gameBoss as RegisteredComponent<unknown>,
  helpRow as RegisteredComponent<unknown>,
  tutorChat as RegisteredComponent<unknown>,
];

export const REGISTRY_ENTRIES: readonly RegisteredComponent<unknown>[] = ENTRIES_LIST;

export const COMPONENT_REGISTRY: Readonly<Record<ComponentId, RegisteredComponent<unknown>>> =
  Object.fromEntries(ENTRIES_LIST.map((entry) => [entry.spec.id, entry])) as Record<
    ComponentId,
    RegisteredComponent<unknown>
  >;

export const ALL_COMPONENT_SPECS: readonly ComponentSpec<unknown>[] = ENTRIES_LIST.map(
  (entry) => entry.spec,
);

export const PLANNABLE_COMPONENT_SPECS: readonly ComponentSpec<unknown>[] =
  ALL_COMPONENT_SPECS.filter((spec) => spec.plannable);

export function getComponentEntry(id: string): RegisteredComponent<unknown> | null {
  if (!(id in COMPONENT_REGISTRY)) return null;
  return COMPONENT_REGISTRY[id as ComponentId];
}

export function getComponentSpec(id: string): ComponentSpec<unknown> | null {
  return getComponentEntry(id)?.spec ?? null;
}

export function isRegisteredComponentId(id: string): id is ComponentId {
  return (ALL_COMPONENT_IDS as readonly string[]).includes(id);
}

export function isPlannableComponentId(id: string): id is PlannableComponentId {
  const entry = getComponentEntry(id);
  return Boolean(entry?.spec.plannable);
}

import type { PlannerMode } from "@gaps/contracts/intel";
import { buildRegistryPromptMenu, type PromptMenuOptions } from "./prompt-menu";

export function registryForPrompt(mode: PlannerMode, options: PromptMenuOptions = {}): string {
  return buildRegistryPromptMenu(mode, options.entries ?? ENTRIES_LIST, {
    includeBeta: options.includeBeta,
  });
}

export { estimateTokens, type PromptMenuOptions } from "./prompt-menu";
export {
  countWords,
  wordBoundedString,
  type RegisteredComponent,
  type RegistryFixture,
} from "./types";

export type { BreakOfferProps } from "./components/break.offer";
export type { ButtonDisputeProps } from "./components/button.dispute";
export type { CelebrateMomentProps } from "./components/celebrate.moment";
export type { ExplainCardProps } from "./components/explain.card";
export type { ExplainRefutationProps } from "./components/explain.refutation";
export type { ExplainRephraseProps } from "./components/explain.rephrase";
export type { FeedbackPanelProps } from "./components/feedback.panel";
export type { GameBossProps } from "./components/game.boss";
export type { HelpRowProps } from "./components/help.row";
export type { GameQuestSlotProps } from "./components/game.quest_slot";
export type { GoalBannerContent, GoalBannerProps } from "./components/goal.banner";
export type { HintCardProps } from "./components/hint.card";
export type { InputChoiceProps } from "./components/input.choice";
export type { InputClozeProps } from "./components/input.cloze";
export type { InputComparisonProps } from "./components/input.comparison";
export type { InputDecimalProps } from "./components/input.decimal";
export type { InputFractionProps } from "./components/input.fraction";
export type { InputMatchProps } from "./components/input.match";
export type { InputMultiSelectProps } from "./components/input.multi_select";
export type { InputNumberProps } from "./components/input.number";
export type { InputOrderProps } from "./components/input.order";
export type { InputQuantityProps } from "./components/input.quantity";
export type { InputTextReaderProps } from "./components/input.text_reader";
export type { InputExemplarCompareProps } from "./components/input.exemplar_compare";
export type { InputAnswerReasonProps } from "./components/input.answer_reason";
export type { MethodChecklistPlanProps } from "./components/method.checklist_plan";
export type { MethodOffAppTaskProps } from "./components/method.off_app_task";
export type { ItemCardProps } from "./components/item.card";
export type { LabelAiMadeProps } from "./components/label.ai_made";
export type { MediaImageContent, MediaImageProps } from "./components/media.image";
export type { NudgeToastProps } from "./components/nudge.toast";
export type { ProgressDotsProps } from "./components/progress.dots";
export type { ReflectConfidenceProps } from "./components/reflect.confidence";
export type { ReflectHelpedMostProps } from "./components/reflect.helped_most";
export type { SummaryCardProps } from "./components/summary.card";
export type { TextFrameProps } from "./components/text.frame";
export type { TutorChatProps } from "./components/tutor.chat";
export type { VisualAreaModelProps } from "./components/visual.area_model";
export type { VisualBarChartContent, VisualBarChartProps } from "./components/visual.bar_chart";
export type { VisualFlowContent, VisualFlowProps } from "./components/visual.flow";
export type { VisualFractionBarProps } from "./components/visual.fraction_bar";
export type { VisualNumberLineProps } from "./components/visual.number_line";
export type { VisualTableContent, VisualTableProps } from "./components/visual.table";
export type { VisualTimelineContent, VisualTimelineProps } from "./components/visual.timeline";
export type { WorkedExampleStepperProps } from "./components/worked_example.stepper";
