import {
  type ComponentId,
  type PlannableComponentId,
  type Ref,
  RefSchema,
} from "@gaps/contracts/intel";
import type { RefResolutionContext, StepActionParams } from "./types";

export const COMPONENT_ACCEPTED_REFS: Readonly<Record<PlannableComponentId, readonly string[]>> = {
  "text.frame": [],
  "goal.banner": [],
  "item.card": ["$item", "$reviewItem", "$prereqItem", "$challengeItem"],
  "visual.fraction_bar": ["$visual.current", "$visual.explanation"],
  "visual.number_line": ["$visual.current", "$visual.explanation"],
  "visual.area_model": ["$visual.current", "$visual.explanation"],
  "visual.table": ["$visual.explanation"],
  "visual.bar_chart": ["$visual.explanation"],
  "visual.timeline": ["$visual.explanation"],
  "visual.flow": ["$visual.explanation"],
  "media.image": ["$media.<assetId>"],
  "explain.card": [
    "$explanation.picture",
    "$explanation.everyday",
    "$explanation.steps",
    "$explanation.requested",
  ],
  "explain.rephrase": [
    "$explanation.picture",
    "$explanation.everyday",
    "$explanation.steps",
    "$explanation.requested",
  ],
  "explain.refutation": ["$misconception.<id>"],
  "hint.card": ["$hint.next"],
  "worked_example.stepper": ["$workedExample"],
  "reflect.confidence": [],
  "reflect.helped_most": [],
  "celebrate.moment": [],
  "nudge.toast": [],
  "break.offer": [],
  "summary.card": ["$summary"],
};

export interface ParsedRef {
  readonly raw: Ref;
  readonly pattern: string;
  readonly id?: string;
}

export function parseRef(raw: string): ParsedRef | null {
  const checked = RefSchema.safeParse(raw);
  if (!checked.success) return null;
  if (raw.startsWith("$misconception.")) {
    return {
      raw: checked.data,
      pattern: "$misconception.<id>",
      id: raw.slice("$misconception.".length),
    };
  }
  if (raw.startsWith("$media.")) {
    return {
      raw: checked.data,
      pattern: "$media.<assetId>",
      id: raw.slice("$media.".length),
    };
  }
  return { raw: checked.data, pattern: raw };
}

export function componentAcceptsRef(componentId: ComponentId, rawRef: string): boolean {
  const parsed = parseRef(rawRef);
  if (!parsed) return false;
  const accepted = COMPONENT_ACCEPTED_REFS[componentId as PlannableComponentId];
  if (!accepted) return false;
  return accepted.includes(parsed.pattern);
}

export function hasMisconceptionRecord(
  ctx: RefResolutionContext,
  misconceptionId: string,
): boolean {
  return ctx.snapshot.content.misconceptionRecords.some((rec) =>
    typeof rec === "string" ? rec === misconceptionId : rec.id === misconceptionId,
  );
}

/**
 * Checks whether a symbolic ref can resolve right now against the snapshot & action params.
 * Actual content hydration is implemented in Phase I4 via RefResolver.
 */
export function canResolveRefNow(
  rawRef: string,
  params: StepActionParams | undefined,
  ctx: RefResolutionContext,
  options?: { readonly inHelpExplain?: boolean; readonly hasActiveItem?: boolean },
): boolean {
  const parsed = parseRef(rawRef);
  if (!parsed) return false;
  const { snapshot } = ctx;

  switch (parsed.pattern) {
    case "$item":
    case "$workedExample":
    case "$hint.next":
    case "$summary":
      return true;
    case "$reviewItem":
      return snapshot.dueReviews.length > 0;
    case "$prereqItem":
      return params?.conceptId
        ? snapshot.prerequisites.some((p) => p.conceptId === params.conceptId)
        : snapshot.prerequisites.length > 0;
    case "$challengeItem":
      return true;
    case "$explanation.picture":
      return snapshot.content.explanationRoutes.includes("picture");
    case "$explanation.everyday":
      return snapshot.content.explanationRoutes.includes("everyday");
    case "$explanation.steps":
      return snapshot.content.explanationRoutes.includes("steps");
    case "$explanation.requested":
      return options?.inHelpExplain === true;
    case "$visual.current": {
      if (options?.hasActiveItem === false) return false;
      if (snapshot.content.templates) {
        return snapshot.content.templates.some((t) => t.visual !== null);
      }
      if (snapshot.content.packSummary) {
        return snapshot.content.packSummary.visualTypes.length > 0;
      }
      return false;
    }
    case "$visual.explanation":
      if (snapshot.content.templates) {
        return (
          snapshot.content.templates.some((t) => t.visual !== null) ||
          snapshot.content.explanationRoutes.includes("picture")
        );
      }
      return (
        snapshot.content.explanationRoutes.includes("picture") ||
        (snapshot.content.packSummary?.visualTypes.length ?? 0) > 0
      );
    case "$misconception.<id>":
      return parsed.id ? hasMisconceptionRecord(ctx, parsed.id) : false;
    case "$media.<assetId>":
      return parsed.id ? Boolean(ctx.availableMediaIds?.has(parsed.id)) : false;
    default:
      return false;
  }
}

export interface ResolvedRefContent {
  readonly ref: string;
  readonly data: unknown;
}

export interface RefResolver {
  resolve(ref: string, params: StepActionParams | undefined): Promise<ResolvedRefContent | null>;
}
