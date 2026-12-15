import { describe, expect, it } from "vitest";
import { getComponentEntry } from "./index";

const METHOD_V2_COMPONENT_IDS = [
  "worked_example.stepper",
  "input.text_reader",
  "input.exemplar_compare",
  "input.answer_reason",
  "method.checklist_plan",
  "method.off_app_task",
] as const;

const FORBIDDEN_CLIENT_KEYS = new Set([
  "key",
  "answerKey",
  "reasonKey",
  "buggyAnswers",
  "distractorMap",
  "flawTags",
  "modelAnswer",
  "correct",
  "blankAnswer",
]);

function collectObjectKeys(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectObjectKeys(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    out.push(k);
    collectObjectKeys(v, out);
  }
  return out;
}

describe("Show–Guide–Solo v2 components (I9: no keys on client)", () => {
  for (const id of METHOD_V2_COMPONENT_IDS) {
    it(`${id} is registered and none of its fixtures expose keys, buggyAnswers, or correct flags`, () => {
      const entry = getComponentEntry(id);
      expect(entry).not.toBeNull();
      for (const fixture of entry!.fixtures) {
        const keys = collectObjectKeys(fixture.content);
        const leaked = keys.filter((k) => FORBIDDEN_CLIENT_KEYS.has(k));
        expect(leaked, `${id}/${fixture.id} leaked forbidden client keys`).toEqual([]);
      }
    });
  }
});
