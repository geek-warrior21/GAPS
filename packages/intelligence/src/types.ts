import type {
  AttemptOutcome,
  BeliefStatus,
  ComponentId,
  ComponentRole,
  ContentTier,
  IntelTeachingAction,
  LearnerSnapshot,
  Mode,
  MoveFamily,
  PlanBasis,
  PlannerMode,
  PracticeStatus,
  Screen,
  Situation,
  SituationClass,
} from "@gaps/contracts/intel";

export type IntelStepThen =
  | "RETRY_SAME_ITEM"
  | "RETRY_OR_CONTINUE"
  | "GUIDED_PRACTICE"
  | "PREREQ_LOOP_THEN_FOCUS"
  | "CONTINUE_ARC"
  | "REPLAN_NEXT_FOCUS"
  | "END";

export interface ShownComponentRecord {
  readonly c: ComponentId;
  readonly role: ComponentRole;
  readonly isPromptVisual?: boolean;
  readonly ref?: string;
  readonly hintRung?: 1 | 2 | 3;
}

export interface StepActionParams {
  readonly conceptId?: string;
  readonly route?: string;
  readonly difficulty?: 1 | 2 | 3;
  readonly hintRung?: 1 | 2 | 3;
  readonly offerBreak?: boolean;
  readonly askSimplify?: boolean;
}

export type IntelRuntimeEvent =
  | { readonly type: "session_start" }
  | { readonly type: "continue"; readonly afterInsert?: boolean }
  | {
      readonly type: "attempt";
      readonly outcome: AttemptOutcome;
      readonly tryNo: 1 | 2;
      readonly assistance: 0 | 1 | 2 | 3;
      readonly misconceptionId?: string;
      readonly isReview?: boolean;
      readonly justBecameDemonstrated?: boolean;
    }
  | {
      readonly type: "help";
      readonly kind: "hint" | "explain" | "worked_example";
      readonly route?: string;
    }
  | { readonly type: "focus_changed" }
  | {
      readonly type: "idle";
      readonly elapsedIdleSeconds: number;
      readonly duringExplanation?: boolean;
    };

export interface IntelRuntimeState {
  readonly stepSeq: number;
  readonly remainingSeconds: number;
  readonly elapsedSeconds: number;
  readonly mode: Mode;
  readonly focusConceptId: string;
  readonly focusStatus: BeliefStatus;
  readonly prerequisiteStatuses: readonly {
    readonly conceptId: string;
    readonly status: BeliefStatus;
  }[];
  readonly dueReviewConceptIds: readonly string[];
  readonly incorrectOnConcept: number;
  readonly prereqRouteTaken: boolean;
  readonly prereqItemsInLoop: number;
  readonly hintRungShown: 0 | 1 | 2 | 3;
  readonly consecutiveIndependentCorrect: number;
  readonly difficulty: 1 | 2 | 3;
  readonly currentItemServed: boolean;
  readonly currentItemResolved: boolean;
  readonly currentItemId?: string;
  readonly shownComponentsOnItem: readonly ShownComponentRecord[];
  readonly beatIndex: number;
  readonly beatItemsDone: number;
  readonly beatIndependentCorrectDone: number;
  readonly beatEmittedOnce: boolean;
  readonly pendingInsertFor?: "session_start" | "independent_correct" | "concept_demonstrated";
  readonly moveUses: Readonly<Record<string, number>>;
  readonly itemsAttemptedInSession: number;
  readonly reflectCount: number;
  readonly lastReflectAtItem: number | null;
  readonly challengeCount: number;
  readonly retrievalReviewCount: number;
  readonly explanationsByConcept: Readonly<Record<string, number>>;
  readonly explanationRoutesUsedByConcept: Readonly<Record<string, readonly string[]>>;
  readonly explanationRoutesUsedOnItem: readonly string[];
  readonly celebratedConcepts: readonly string[];
  readonly lastBreakAtElapsedSeconds: number | null;
  readonly nudgedItemIds: readonly string[];
  readonly lastReactiveActionOnItem?: {
    readonly action: IntelTeachingAction;
    readonly consecutive: number;
  };
  readonly consecutiveNoValidMoveCount: number;
  readonly usedMoveFamilies: readonly MoveFamily[];
  readonly allowedActionsOverride?: readonly IntelTeachingAction[];
  readonly finished?: boolean;
}

export interface NextStepContext {
  readonly snapshot: LearnerSnapshot;
  readonly basis?: PlanBasis;
  readonly cohortAllowBeta?: boolean;
  readonly contentVersion?: number;
  readonly aiRephraseAllowed?: boolean;
}

export type StepDecisionSource = "referee" | "plan" | "rules_default";

export interface NextStepOutput {
  readonly situation: Situation;
  readonly situationClass: SituationClass;
  readonly action: IntelTeachingAction;
  readonly params: StepActionParams;
  readonly screen: Screen;
  readonly source: StepDecisionSource;
  readonly reasonCode: string;
  readonly beatId?: string;
  readonly moveId?: string;
  readonly then?: IntelStepThen;
  readonly fallbackUsed: boolean;
  readonly enqueueReplan?: "concept_demonstrated" | "arc_exhausted" | "no_valid_moves";
  readonly state: IntelRuntimeState;
}

export type ValidationErrorCode =
  | "V01"
  | "V02"
  | "V03"
  | "V04"
  | "V05"
  | "V06"
  | "V07"
  | "V08"
  | "V09"
  | "V10"
  | "V11"
  | "V12"
  | "V13"
  | "V14"
  | "V15"
  | "V16"
  | "V17";

export interface ValidationError {
  readonly code: ValidationErrorCode;
  readonly path: string;
  readonly message: string;
}

export interface ValidationResult {
  readonly ok: boolean;
  readonly errors: readonly ValidationError[];
}

export interface ComponentCatalogMeta {
  readonly id: ComponentId;
  readonly role: ComponentRole;
  readonly plannable: boolean;
  readonly status: "stable" | "beta";
  readonly modes: readonly Mode[];
  readonly subjects: "*" | readonly string[];
  readonly estSeconds: number;
  readonly refs: readonly string[];
  readonly knobs: Readonly<Record<string, readonly (string | boolean)[]>>;
  readonly textProps?: Readonly<Record<string, { readonly maxWords: number }>>;
  readonly a11yNeeds: readonly ("altText" | "textAlternative" | "staticVariant")[];
}

export interface RefResolutionContext {
  readonly snapshot: LearnerSnapshot;
  readonly availableMediaIds?: ReadonlySet<string>;
  readonly availableContentTiers?: Readonly<Record<string, ContentTier>>;
}

export interface ValidatePlanContext extends RefResolutionContext {
  readonly cohortAllowBeta?: boolean;
  readonly expectedWorldId?: string;
  readonly expectedStudentId?: string;
  readonly expectedContentVersion?: number;
  readonly expectedMode?: PlannerMode;
  readonly subjectId?: string;
  readonly forbiddenAnswerKeys?: readonly string[];
  readonly moderateText?: (text: string) => boolean;
  readonly customSpecs?: Readonly<Record<string, ComponentCatalogMeta>>;
}

export type PackPracticeStatus = PracticeStatus;
