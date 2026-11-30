import {
  ARC_ACTIONS,
  ALL_COMPONENT_IDS,
  COMPONENT_ROLES,
  LessonPlanSchema,
  NON_PLANNABLE_COMPONENT_IDS,
  PLANNABLE_COMPONENT_IDS,
  SITUATION_CLASSES,
  type ComponentId,
  type IntelTeachingAction,
  type LessonPlan,
  type MoveSituation,
  type Screen,
  type Situation,
} from "@gaps/contracts/intel";
import { canUseActionUnderCaps, FREQUENCY_CAPS, recordActionInState } from "../caps";
import { checkActionPreconditions, isActionInEnvelope } from "../envelopes";
import { createInitialRuntimeState } from "../interpreter";
import { canResolveRefNow, componentAcceptsRef } from "../refs";
import type {
  ComponentCatalogMeta,
  IntelRuntimeState,
  StepActionParams,
  ValidatePlanContext,
  ValidationError,
  ValidationResult,
} from "../types";
import { BUILTIN_COMPONENT_CATALOG, validateComponentProps } from "./specs";
import { validateFrameText, validateScreenTextProps, WORD_LIMITS } from "./text";

const KNOWN_COMPONENT_SET = new Set<string>(ALL_COMPONENT_IDS);
const PLANNABLE_COMPONENT_SET = new Set<string>(PLANNABLE_COMPONENT_IDS);
const INJECTED_SET = new Set<string>([
  "feedback.panel",
  "progress.dots",
  "label.ai_made",
  "button.dispute",
]);
const NON_PLANNABLE_SET = new Set<string>(NON_PLANNABLE_COMPONENT_IDS);
const ARC_ACTION_SET = new Set<string>(ARC_ACTIONS);

function getCatalogSpec(id: string, ctx: ValidatePlanContext): ComponentCatalogMeta | undefined {
  return ctx.customSpecs?.[id] ?? BUILTIN_COMPONENT_CATALOG[id];
}

function estimateScreenSeconds(screen: Screen, ctx: ValidatePlanContext): number {
  let sum = 0;
  for (const dir of screen.components) {
    sum += getCatalogSpec(dir.c, ctx)?.estSeconds ?? 20;
  }
  return sum;
}

function estimateBeatSeconds(beat: LessonPlan["arc"][number], ctx: ValidatePlanContext): number {
  const perStep = estimateScreenSeconds(beat.screen, ctx);
  if ("once" in beat.until) return perStep;
  if ("items" in beat.until) return perStep * beat.until.items;
  if ("independentCorrect" in beat.until) return perStep * beat.until.independentCorrect;
  return perStep * beat.until.maxItems;
}

function validateRawScreen(
  rawScreen: unknown,
  path: string,
  action: IntelTeachingAction | undefined,
  params: StepActionParams | undefined,
  situation: Situation,
  ctx: ValidatePlanContext,
  errors: ValidationError[],
): void {
  if (!rawScreen || typeof rawScreen !== "object") return;
  const s = rawScreen as { components?: unknown };
  if (!Array.isArray(s.components)) return;

  if (s.components.length === 0 || s.components.length > FREQUENCY_CAPS.maxComponentsPerScreen) {
    errors.push({
      code: "V08",
      path: `${path}.components`,
      message: `Screen must contain 1..${FREQUENCY_CAPS.maxComponentsPerScreen} components`,
    });
  }

  const mode = ctx.expectedMode ?? ctx.snapshot.session.mode;
  const reducedMotion = ctx.snapshot.accessibility.reducedMotion;
  const screenReader = ctx.snapshot.accessibility.screenReader;
  const inHelpExplain = situation === "help_explain";

  s.components.forEach((rawDir, idx) => {
    if (!rawDir || typeof rawDir !== "object") return;
    const dir = rawDir as { c?: unknown; props?: Record<string, unknown>; ref?: unknown };
    const dirPath = `${path}.components[${idx}]`;
    const cid = typeof dir.c === "string" ? dir.c : "";

    if (!KNOWN_COMPONENT_SET.has(cid)) {
      errors.push({
        code: "V02",
        path: `${dirPath}.c`,
        message: `Unknown component '${cid}'`,
      });
      return;
    }

    if (INJECTED_SET.has(cid)) {
      errors.push({
        code: "V06",
        path: `${dirPath}.c`,
        message: `Runtime-injected component '${cid}' cannot be placed in a plan`,
      });
      return;
    }

    if (NON_PLANNABLE_SET.has(cid) || !PLANNABLE_COMPONENT_SET.has(cid)) {
      errors.push({
        code: "V02",
        path: `${dirPath}.c`,
        message: `Component '${cid}' is not plannable`,
      });
      return;
    }

    const spec = getCatalogSpec(cid, ctx);
    if (!spec) {
      errors.push({
        code: "V02",
        path: `${dirPath}.c`,
        message: `Missing spec for component '${cid}'`,
      });
      return;
    }

    if (spec.status === "beta" && ctx.cohortAllowBeta !== true) {
      errors.push({
        code: "V02",
        path: `${dirPath}.c`,
        message: `Beta component '${cid}' is disallowed for this cohort`,
      });
    }

    if (!spec.modes.includes(mode)) {
      errors.push({
        code: "V02",
        path: `${dirPath}.c`,
        message: `Component '${cid}' is not allowed in mode '${mode}'`,
      });
    }

    if (spec.subjects !== "*" && ctx.subjectId && !spec.subjects.includes(ctx.subjectId)) {
      errors.push({
        code: "V02",
        path: `${dirPath}.c`,
        message: `Component '${cid}' is not allowed for subject '${ctx.subjectId}'`,
      });
    }

    if (cid === "explain.rephrase" && !ctx.snapshot.content.aiRephraseAllowed) {
      errors.push({
        code: "V02",
        path: `${dirPath}.c`,
        message: "explain.rephrase is disallowed when aiRephraseAllowed is false",
      });
    }

    // V03: props schema and knob bounds
    const propsRes = validateComponentProps(cid, dir.props);
    if (!propsRes.ok) {
      errors.push({
        code: "V03",
        path: `${dirPath}.props`,
        message: propsRes.message ?? "Invalid component props",
      });
    }

    // V04: ref validity, acceptance, and resolvability
    if (dir.ref !== undefined) {
      const refStr = typeof dir.ref === "string" ? dir.ref : "";
      if (!componentAcceptsRef(cid as ComponentId, refStr)) {
        errors.push({
          code: "V04",
          path: `${dirPath}.ref`,
          message: `Component '${cid}' does not accept ref '${refStr}'`,
        });
      } else if (
        !canResolveRefNow(refStr, params, ctx, {
          inHelpExplain,
          hasActiveItem: true,
        })
      ) {
        errors.push({
          code: "V04",
          path: `${dirPath}.ref`,
          message: `Ref '${refStr}' cannot resolve against this learner snapshot`,
        });
      }
    }

    // V16: accessibility compliance
    const propsObj = dir.props;
    if (reducedMotion && propsObj) {
      if (propsObj.animate === true) {
        errors.push({
          code: "V16",
          path: `${dirPath}.props.animate`,
          message: "animate must be false when reducedMotion is enabled",
        });
      }
      if (propsObj.intensity === "big") {
        errors.push({
          code: "V16",
          path: `${dirPath}.props.intensity`,
          message: "celebrate.moment intensity must not be 'big' when reducedMotion is enabled",
        });
      }
    }
    if (
      screenReader &&
      spec.a11yNeeds.includes("textAlternative") &&
      propsObj?.interactive === true
    ) {
      if (
        typeof propsObj.textAlternative !== "string" ||
        propsObj.textAlternative.trim().length === 0
      ) {
        errors.push({
          code: "V16",
          path: `${dirPath}.props.textAlternative`,
          message: "textAlternative is required under screenReader mode when visual is interactive",
        });
      }
    }

    // Check ref-bearing item action consistency (unused param silence)
    void action;
  });
}

function dedupeErrors(errors: readonly ValidationError[]): ValidationError[] {
  const seen = new Set<string>();
  const out: ValidationError[] = [];
  for (const e of errors) {
    const key = `${e.code}|${e.path}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(e);
    }
  }
  return out;
}

/**
 * Pure validator implementing every code V01-V17 in docs/INTELLIGENCE.md §A11 + §A20.1.
 */
export function validatePlan(rawPlan: unknown, ctx: ValidatePlanContext): ValidationResult {
  const errors: ValidationError[] = [];

  if (!rawPlan || typeof rawPlan !== "object" || Array.isArray(rawPlan)) {
    return {
      ok: false,
      errors: [{ code: "V01", path: "", message: "Plan must be a JSON object" }],
    };
  }

  const obj = rawPlan as Record<string, unknown>;
  const expectedMode = ctx.expectedMode ?? ctx.snapshot.session.mode;
  const focusId = ctx.snapshot.focus.conceptId;
  const focusStatus = ctx.snapshot.focus.belief?.status ?? "not_assessed";

  // V17: scope & basis checks
  const rawScope = obj.scope as Record<string, unknown> | undefined;
  if (rawScope) {
    if (rawScope.conceptId !== focusId) {
      errors.push({
        code: "V17",
        path: "scope.conceptId",
        message: `scope.conceptId (${String(rawScope.conceptId)}) does not match focus (${focusId})`,
      });
    }
    if (rawScope.mode !== expectedMode) {
      errors.push({
        code: "V17",
        path: "scope.mode",
        message: `scope.mode (${String(rawScope.mode)}) does not match session mode (${expectedMode})`,
      });
    }
  }
  const rawBasis = obj.basis as Record<string, unknown> | undefined;
  if (rawBasis) {
    if (ctx.expectedWorldId && rawBasis.worldId !== ctx.expectedWorldId) {
      errors.push({
        code: "V17",
        path: "basis.worldId",
        message: "basis.worldId does not match session worldId",
      });
    }
    if (ctx.expectedStudentId && rawBasis.studentId !== ctx.expectedStudentId) {
      errors.push({
        code: "V17",
        path: "basis.studentId",
        message: "basis.studentId does not match session studentId",
      });
    }
    if (
      ctx.expectedContentVersion !== undefined &&
      rawBasis.contentVersion !== ctx.expectedContentVersion
    ) {
      errors.push({
        code: "V17",
        path: "basis.contentVersion",
        message: "basis.contentVersion is stale",
      });
    }
  }

  // V15: theme vs snapshot.interests
  const rawVoice = obj.voice as Record<string, unknown> | undefined;
  if (rawVoice && rawVoice.theme !== null && rawVoice.theme !== undefined) {
    const themeStr = String(rawVoice.theme);
    if (!ctx.snapshot.interests.includes(themeStr as never)) {
      errors.push({
        code: "V15",
        path: "voice.theme",
        message: `voice.theme '${themeStr}' is not in learner interests`,
      });
    }
  }

  // V10-V14 on intent & studentGoal
  if (typeof obj.intent === "string") {
    errors.push(
      ...validateFrameText(obj.intent, {
        path: "intent",
        maxWords: WORD_LIMITS.intent,
        checkMath: false,
        moderateText: ctx.moderateText,
      }),
    );
  }
  if (typeof obj.studentGoal === "string") {
    errors.push(
      ...validateFrameText(obj.studentGoal, {
        path: "studentGoal",
        maxWords: WORD_LIMITS.studentGoal,
        forbiddenAnswerKeys: ctx.forbiddenAnswerKeys,
        moderateText: ctx.moderateText,
      }),
    );
  }

  // V06 on raw moves & presentation before schema pruning catches them generically
  if (obj.moves && typeof obj.moves === "object" && !Array.isArray(obj.moves)) {
    for (const [sitKey, moveList] of Object.entries(obj.moves as Record<string, unknown>)) {
      const sitClass = SITUATION_CLASSES[sitKey as Situation];
      if (sitClass === "fixed" || sitClass === "fixed_action") {
        errors.push({
          code: "V06",
          path: `moves.${sitKey}`,
          message: `Moves cannot be authored for ${sitClass} situation '${sitKey}'`,
        });
        continue;
      }
      if (!sitClass) {
        errors.push({
          code: "V01",
          path: `moves.${sitKey}`,
          message: `Unknown move situation '${sitKey}'`,
        });
        continue;
      }
      if (Array.isArray(moveList)) {
        if (moveList.length > FREQUENCY_CAPS.maxMovesPerSituation) {
          errors.push({
            code: "V08",
            path: `moves.${sitKey}`,
            message: `At most ${FREQUENCY_CAPS.maxMovesPerSituation} moves allowed for '${sitKey}'`,
          });
        }
        moveList.forEach((rawMove, idx) => {
          if (!rawMove || typeof rawMove !== "object") return;
          const m = rawMove as {
            action?: IntelTeachingAction;
            params?: StepActionParams;
            screen?: Screen;
          };
          const mPath = `moves.${sitKey}[${idx}]`;
          if (m.action && !isActionInEnvelope(sitKey as Situation, m.action)) {
            errors.push({
              code: "V05",
              path: `${mPath}.action`,
              message: `Action '${m.action}' is not in envelope for '${sitKey}'`,
            });
          } else if (m.action) {
            const preState = createInitialRuntimeState(ctx.snapshot, {
              consecutiveIndependentCorrect: sitKey === "independent_correct" ? 2 : 0,
            });
            const pre = checkActionPreconditions(
              m.action,
              m.params,
              preState,
              { snapshot: ctx.snapshot },
              sitKey as Situation,
            );
            if (!pre.ok) {
              errors.push({
                code: "V05",
                path: `${mPath}.action`,
                message: pre.reason ?? "Precondition failed",
              });
            }
          }
          validateRawScreen(
            m.screen,
            `${mPath}.screen`,
            m.action,
            m.params,
            sitKey as MoveSituation,
            ctx,
            errors,
          );
        });
      }
    }
  }

  if (
    obj.presentation &&
    typeof obj.presentation === "object" &&
    !Array.isArray(obj.presentation)
  ) {
    for (const [sitKey, presScreen] of Object.entries(
      obj.presentation as Record<string, unknown>,
    )) {
      const sitClass = SITUATION_CLASSES[sitKey as Situation];
      if (sitClass === "fixed") {
        errors.push({
          code: "V06",
          path: `presentation.${sitKey}`,
          message: `Presentation cannot override fixed situation '${sitKey}'`,
        });
      } else if (sitClass !== "fixed_action") {
        errors.push({
          code: "V01",
          path: `presentation.${sitKey}`,
          message: `Presentation only applies to fixed_action situations, got '${sitKey}'`,
        });
      } else {
        validateRawScreen(
          presScreen,
          `presentation.${sitKey}`,
          undefined,
          undefined,
          sitKey as Situation,
          ctx,
          errors,
        );
      }
    }
  }

  // V07 + Beat inspection on raw arc
  const rawArc = obj.arc;
  if (Array.isArray(rawArc)) {
    if (rawArc.length < 2 || rawArc.length > 10) {
      errors.push({
        code: "V07",
        path: "arc",
        message: "Arc must have between 2 and 10 beats",
      });
    }

    const beatIds = new Set<string>();
    let hasIndependentPractice = false;
    let firstFocusItemAction: string | null = null;
    let simState: IntelRuntimeState = createInitialRuntimeState(ctx.snapshot);

    rawArc.forEach((rawBeat, idx) => {
      if (!rawBeat || typeof rawBeat !== "object") return;
      const b = rawBeat as {
        id?: string;
        action?: IntelTeachingAction;
        params?: StepActionParams;
        screen?: Screen;
      };
      const bPath = `arc[${idx}]`;

      if (b.id) {
        if (beatIds.has(b.id)) {
          errors.push({
            code: "V07",
            path: `${bPath}.id`,
            message: `Duplicate beat id '${b.id}'`,
          });
        }
        beatIds.add(b.id);
      }

      if (b.action) {
        if (!ARC_ACTION_SET.has(b.action)) {
          errors.push({
            code: "V05",
            path: `${bPath}.action`,
            message: `Action '${b.action}' is not allowed in an arc`,
          });
        } else {
          // Track first beat that serves a focus item
          const servesFocusItem =
            (b.action === "DIAGNOSE" ||
              b.action === "GUIDED_PRACTICE" ||
              b.action === "INDEPENDENT_PRACTICE" ||
              b.action === "CHALLENGE") &&
            (!b.params?.conceptId || b.params.conceptId === focusId);

          if (servesFocusItem && firstFocusItemAction === null) {
            firstFocusItemAction = b.action;
          }
          if (b.action === "INDEPENDENT_PRACTICE") {
            hasIndependentPractice = true;
          }

          // Check preconditions & caps sequentially across the arc
          const simForBeat =
            b.action === "CHALLENGE" && hasIndependentPractice
              ? {
                  ...simState,
                  consecutiveIndependentCorrect: Math.max(
                    2,
                    simState.consecutiveIndependentCorrect,
                  ),
                }
              : simState;
          const pre = checkActionPreconditions(
            b.action,
            b.params,
            simForBeat,
            { snapshot: ctx.snapshot },
            "session_start",
          );
          if (!pre.ok) {
            errors.push({
              code: "V05",
              path: `${bPath}.action`,
              message: pre.reason ?? "Arc beat precondition failed",
            });
          }

          const rawPacing = obj.pacing as
            { reflectEveryItems?: number; maxExplanations?: number } | undefined;
          const fakePacing = {
            pacing: {
              reflectEveryItems: Math.max(5, rawPacing?.reflectEveryItems ?? 5),
              maxExplanations: Math.min(3, Math.max(1, rawPacing?.maxExplanations ?? 2)) as
                1 | 2 | 3,
              breakAfterMisses: 4 as const,
            },
          };
          const capCheck = canUseActionUnderCaps(b.action, "session_start", simState, fakePacing);
          if (!capCheck.ok) {
            errors.push({
              code: "V08",
              path: `${bPath}.action`,
              message: capCheck.reason ?? "Arc beat exceeds frequency cap",
            });
          }
          simState = recordActionInState(simState, b.action, "session_start", b.params);
        }
      }

      validateRawScreen(
        b.screen,
        `${bPath}.screen`,
        b.action,
        b.params,
        "session_start",
        ctx,
        errors,
      );
    });

    if ((expectedMode === "learn" || expectedMode === "explore") && !hasIndependentPractice) {
      errors.push({
        code: "V07",
        path: "arc",
        message:
          "Arc must include at least one INDEPENDENT_PRACTICE beat in learn and explore modes",
      });
    }

    const lastBeat = rawArc[rawArc.length - 1] as { action?: string } | undefined;
    if (lastBeat && lastBeat.action !== "ADVANCE") {
      errors.push({
        code: "V07",
        path: `arc[${rawArc.length - 1}].action`,
        message: "The last beat of an arc must be ADVANCE",
      });
    }

    if (
      (expectedMode === "learn" || expectedMode === "review") &&
      focusStatus === "not_assessed" &&
      firstFocusItemAction !== null &&
      firstFocusItemAction !== "DIAGNOSE"
    ) {
      errors.push({
        code: "V07",
        path: "arc",
        message:
          "When focus is not_assessed in learn or review mode, first focus-item beat must be DIAGNOSE",
      });
    }
  }

  // Run schema parse (strip server metadata fields if evaluating a StoredPlan)
  const schemaCandidate = { ...obj };
  delete schemaCandidate.planId;
  delete schemaCandidate.basis;
  delete schemaCandidate.policyVersion;
  delete schemaCandidate.provider;
  delete schemaCandidate.model;
  delete schemaCandidate.promptVersion;

  const schemaRes = LessonPlanSchema.safeParse(schemaCandidate);
  if (!schemaRes.success) {
    const specificPaths = new Set(errors.map((e) => e.path));
    for (const issue of schemaRes.error.issues) {
      const p = issue.path.join(".");
      const alreadyCaptured = [...specificPaths].some(
        (sp) => p === sp || p.startsWith(`${sp}.`) || sp.startsWith(`${p}.`),
      );
      if (!alreadyCaptured) {
        errors.push({
          code: "V01",
          path: p,
          message: issue.message,
        });
      }
    }
  } else {
    const plan = schemaRes.data;

    // V09 BUDGET: summed estSeconds <= 1.2 * session.budgetSeconds
    const totalEstSeconds = plan.arc.reduce((acc, b) => acc + estimateBeatSeconds(b, ctx), 0);
    if (totalEstSeconds > 1.2 * ctx.snapshot.session.budgetSeconds) {
      errors.push({
        code: "V09",
        path: "arc",
        message: `Estimated duration ${totalEstSeconds}s exceeds 1.2x budget (${1.2 * ctx.snapshot.session.budgetSeconds}s)`,
      });
    }

    // V10-V14 on screen text props across arc, moves, presentation
    plan.arc.forEach((b, idx) => {
      errors.push(
        ...validateScreenTextProps(b.screen, `arc[${idx}].screen`, {
          forbiddenAnswerKeys: ctx.forbiddenAnswerKeys,
          moderateText: ctx.moderateText,
        }),
      );
    });
    for (const [sitKey, list] of Object.entries(plan.moves)) {
      list?.forEach((m, idx) => {
        errors.push(
          ...validateScreenTextProps(m.screen, `moves.${sitKey}[${idx}].screen`, {
            forbiddenAnswerKeys: ctx.forbiddenAnswerKeys,
            moderateText: ctx.moderateText,
          }),
        );
      });
    }
    for (const [sitKey, scr] of Object.entries(plan.presentation)) {
      if (scr) {
        errors.push(
          ...validateScreenTextProps(scr, `presentation.${sitKey}`, {
            forbiddenAnswerKeys: ctx.forbiddenAnswerKeys,
            moderateText: ctx.moderateText,
          }),
        );
      }
    }
  }

  void COMPONENT_ROLES;
  const finalErrors = dedupeErrors(errors);
  return {
    ok: finalErrors.length === 0,
    errors: finalErrors,
  };
}
