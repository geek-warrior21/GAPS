"use client";

import React, { useEffect, useSyncExternalStore } from "react";
import type { ComponentId } from "@gaps/contracts/intel";
import type { BoundScreenComponent, BoundScreenProps } from "./bind";

type EntryModule = { readonly default: BoundScreenComponent };

/**
 * The one registry map: every registered component, each code-split into its own chunk with its
 * props schema (I7 follow-up A3). A chunk loads the first time a screen names the component (or
 * when a page preloads it) and is kept, so every later render is synchronous: no placeholder
 * flash between screens. The component validates its props inside the chunk (see bind.tsx).
 */
const LOADERS: Readonly<Record<ComponentId, () => Promise<EntryModule>>> = {
  "text.frame": () => import("./entries/text.frame"),
  "goal.banner": () => import("./entries/goal.banner"),
  "item.card": () => import("./entries/item.card"),
  "visual.fraction_bar": () => import("./entries/visual.fraction_bar"),
  "visual.number_line": () => import("./entries/visual.number_line"),
  "visual.area_model": () => import("./entries/visual.area_model"),
  "visual.table": () => import("./entries/visual.table"),
  "visual.bar_chart": () => import("./entries/visual.bar_chart"),
  "visual.timeline": () => import("./entries/visual.timeline"),
  "visual.flow": () => import("./entries/visual.flow"),
  "media.image": () => import("./entries/media.image"),
  "explain.card": () => import("./entries/explain.card"),
  "explain.rephrase": () => import("./entries/explain.rephrase"),
  "explain.refutation": () => import("./entries/explain.refutation"),
  "hint.card": () => import("./entries/hint.card"),
  "worked_example.stepper": () => import("./entries/worked_example.stepper"),
  "reflect.confidence": () => import("./entries/reflect.confidence"),
  "reflect.helped_most": () => import("./entries/reflect.helped_most"),
  "celebrate.moment": () => import("./entries/celebrate.moment"),
  "nudge.toast": () => import("./entries/nudge.toast"),
  "break.offer": () => import("./entries/break.offer"),
  "summary.card": () => import("./entries/summary.card"),
  "input.number": () => import("./entries/input.number"),
  "input.fraction": () => import("./entries/input.fraction"),
  "input.decimal": () => import("./entries/input.decimal"),
  "input.comparison": () => import("./entries/input.comparison"),
  "input.choice": () => import("./entries/input.choice"),
  "input.multi_select": () => import("./entries/input.multi_select"),
  "input.order": () => import("./entries/input.order"),
  "input.match": () => import("./entries/input.match"),
  "input.cloze": () => import("./entries/input.cloze"),
  "input.quantity": () => import("./entries/input.quantity"),
  "input.text_reader": () => import("./entries/input.text_reader"),
  "input.exemplar_compare": () => import("./entries/input.exemplar_compare"),
  "input.answer_reason": () => import("./entries/input.answer_reason"),
  "method.checklist_plan": () => import("./entries/method.checklist_plan"),
  "method.off_app_task": () => import("./entries/method.off_app_task"),
  "feedback.panel": () => import("./entries/feedback.panel"),
  "progress.dots": () => import("./entries/progress.dots"),
  "label.ai_made": () => import("./entries/label.ai_made"),
  "button.dispute": () => import("./entries/button.dispute"),
  "game.quest_slot": () => import("./entries/game.quest_slot"),
  "game.boss": () => import("./entries/game.boss"),
  "help.row": () => import("./entries/help.row"),
  "tutor.chat": () => import("./entries/tutor.chat"),
};

const loaded = new Map<ComponentId, BoundScreenComponent>();
const inflight = new Map<ComponentId, Promise<BoundScreenComponent>>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Loads one component chunk (once); resolves to its bound renderer. */
export function loadScreenComponent(id: ComponentId): Promise<BoundScreenComponent> {
  const ready = loaded.get(id);
  if (ready) return Promise.resolve(ready);
  let pending = inflight.get(id);
  if (!pending) {
    pending = LOADERS[id]().then((mod) => {
      loaded.set(id, mod.default);
      inflight.delete(id);
      for (const listener of listeners) listener();
      return mod.default;
    });
    inflight.set(id, pending);
  }
  return pending;
}

export const ALL_SCREEN_COMPONENT_IDS = Object.keys(LOADERS) as ComponentId[];

/** Warms component chunks a page is about to show, after first paint (not first-load JS). */
export function preloadScreenComponents(
  ids: readonly ComponentId[] = ALL_SCREEN_COMPONENT_IDS,
): Promise<BoundScreenComponent[]> {
  return Promise.all(ids.map(loadScreenComponent));
}

/** Shown only the first time a component is named, while its chunk loads. */
function ComponentLoading() {
  return <div data-testid="screen-component-loading" aria-hidden="true" />;
}

function lazyScreenComponent(id: ComponentId): BoundScreenComponent {
  function LazyScreenComponent(props: BoundScreenProps) {
    const snapshot = () => loaded.get(id) ?? null;
    const Component = useSyncExternalStore(subscribe, snapshot, snapshot);
    useEffect(() => {
      if (!Component) void loadScreenComponent(id);
    }, [Component]);
    if (!Component) return <ComponentLoading />;
    return React.createElement(Component, props);
  }
  LazyScreenComponent.displayName = `LazyScreen(${id})`;
  return LazyScreenComponent;
}

export const SCREEN_REGISTRY_MAP: Readonly<Record<ComponentId, BoundScreenComponent>> =
  Object.fromEntries(ALL_SCREEN_COMPONENT_IDS.map((id) => [id, lazyScreenComponent(id)])) as Record<
    ComponentId,
    BoundScreenComponent
  >;
