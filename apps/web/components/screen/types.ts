import type { AccessibilityPrefs } from "./accessibility";

export interface ScreenActionCallbacks {
  readonly answerValue?: string;
  readonly onAnswerChange?: (value: string) => void;
  readonly onSubmitAnswer?: () => void;
  readonly disabled?: boolean;
  readonly isSubmitting?: boolean;
  readonly loading?: boolean;
  readonly loadingHelp?: boolean;

  readonly multiSelectIds?: readonly string[];
  readonly onMultiSelectChange?: (ids: string[]) => void;

  readonly matchPairs?: Readonly<Record<string, string>>;
  readonly onMatchChange?: (pairs: Record<string, string>) => void;

  readonly clozeValue?: string;
  readonly onClozeChange?: (value: string) => void;

  readonly quantityUnit?: string;
  readonly onQuantityUnitChange?: (unit: string) => void;

  readonly onContinue?: () => void;
  readonly onTryAgain?: () => void;
  readonly onHint?: () => void;
  readonly onExplain?: () => void;
  readonly onWorkedExample?: () => void;
  readonly onTryEasier?: () => void;
  readonly onTakeBreak?: () => void;
  readonly onSwitchTopic?: () => void;
  readonly onBackHome?: () => void;
  readonly onBackToPlay?: () => void;
  readonly onPractiseConcept?: (conceptId: string) => void;

  readonly onReflectConfidence?: (value: "lost" | "getting_there" | "got_it") => void;
  readonly onReflectHelpedMost?: (optionId: string) => void;
  readonly onDisputeItem?: (itemInstanceId: string, reason: string) => void;

  readonly onStartQuest?: () => void;
  readonly onStartBoss?: (unitId: string, worldId: string) => void;
}

export interface ScreenRenderContext<P = Record<string, unknown>, C = unknown> {
  readonly props: P;
  readonly content?: C;
  readonly callbacks?: ScreenActionCallbacks;
  readonly a11y: AccessibilityPrefs;
}
