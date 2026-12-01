"use client";

import React from "react";
import type { ComponentId } from "@gaps/contracts/intel";
import type { ScreenRenderContext } from "./types";
import { GoalBannerScreen, TextFrameScreen } from "./components/FrameScreens";
import {
  GameBossScreen,
  GameQuestSlotScreen,
  TutorChatScreen,
} from "./components/GameTutorScreens";
import {
  ButtonDisputeScreen,
  FeedbackPanelScreen,
  LabelAiMadeScreen,
  ProgressDotsScreen,
} from "./components/InjectedScreens";
import {
  InputChoiceScreen,
  InputClozeScreen,
  InputComparisonScreen,
  InputDecimalScreen,
  InputFractionScreen,
  InputMatchScreen,
  InputMultiSelectScreen,
  InputNumberScreen,
  InputOrderScreen,
  InputQuantityScreen,
} from "./components/InputScreens";
import { HelpRowScreen } from "./components/HelpRowScreen";
import { ItemCardScreen } from "./components/ItemCardScreen";
import {
  BreakOfferScreen,
  CelebrateMomentScreen,
  NudgeToastScreen,
  ReflectConfidenceScreen,
  ReflectHelpedMostScreen,
  SummaryCardScreen,
} from "./components/ReflectMetaScreens";
import {
  ExplainCardScreen,
  ExplainRefutationScreen,
  ExplainRephraseScreen,
  HintCardScreen,
  WorkedExampleStepperScreen,
} from "./components/TeachScaffoldScreens";
import {
  MediaImageScreen,
  VisualAreaModelScreen,
  VisualBarChartScreen,
  VisualFlowScreen,
  VisualFractionBarScreen,
  VisualNumberLineScreen,
  VisualTableScreen,
  VisualTimelineScreen,
} from "./components/VisualScreens";

export type ScreenRendererComponent = (ctx: ScreenRenderContext<never, never>) => React.ReactNode;

function adapt<P, C>(
  fn: (ctx: ScreenRenderContext<P, C>) => React.ReactNode,
): ScreenRendererComponent {
  return fn as unknown as ScreenRendererComponent;
}

export const SCREEN_REGISTRY_MAP: Readonly<Record<ComponentId, ScreenRendererComponent>> = {
  "text.frame": adapt(TextFrameScreen),
  "goal.banner": adapt(GoalBannerScreen),
  "item.card": adapt(ItemCardScreen),
  "visual.fraction_bar": adapt(VisualFractionBarScreen),
  "visual.number_line": adapt(VisualNumberLineScreen),
  "visual.area_model": adapt(VisualAreaModelScreen),
  "visual.table": adapt(VisualTableScreen),
  "visual.bar_chart": adapt(VisualBarChartScreen),
  "visual.timeline": adapt(VisualTimelineScreen),
  "visual.flow": adapt(VisualFlowScreen),
  "media.image": adapt(MediaImageScreen),
  "explain.card": adapt(ExplainCardScreen),
  "explain.rephrase": adapt(ExplainRephraseScreen),
  "explain.refutation": adapt(ExplainRefutationScreen),
  "hint.card": adapt(HintCardScreen),
  "worked_example.stepper": adapt(WorkedExampleStepperScreen),
  "reflect.confidence": adapt(ReflectConfidenceScreen),
  "reflect.helped_most": adapt(ReflectHelpedMostScreen),
  "celebrate.moment": adapt(CelebrateMomentScreen),
  "nudge.toast": adapt(NudgeToastScreen),
  "break.offer": adapt(BreakOfferScreen),
  "summary.card": adapt(SummaryCardScreen),
  "input.number": adapt(InputNumberScreen),
  "input.fraction": adapt(InputFractionScreen),
  "input.decimal": adapt(InputDecimalScreen),
  "input.comparison": adapt(InputComparisonScreen),
  "input.choice": adapt(InputChoiceScreen),
  "input.multi_select": adapt(InputMultiSelectScreen),
  "input.order": adapt(InputOrderScreen),
  "input.match": adapt(InputMatchScreen),
  "input.cloze": adapt(InputClozeScreen),
  "input.quantity": adapt(InputQuantityScreen),
  "feedback.panel": adapt(FeedbackPanelScreen),
  "progress.dots": adapt(ProgressDotsScreen),
  "label.ai_made": adapt(LabelAiMadeScreen),
  "button.dispute": adapt(ButtonDisputeScreen),
  "game.quest_slot": adapt(GameQuestSlotScreen),
  "game.boss": adapt(GameBossScreen),
  "help.row": adapt(HelpRowScreen),
  "tutor.chat": adapt(TutorChatScreen),
};
