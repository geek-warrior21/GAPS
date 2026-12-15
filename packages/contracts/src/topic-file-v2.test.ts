import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateTopicFileV2 } from "./topic-file-v2";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const FIXTURES_DIR = path.join(ROOT, "fixtures/content-v2");
const FAILING_DIR = path.join(FIXTURES_DIR, "failing");
const TEMPLATES_DIR = path.join(ROOT, "docs/content-templates");

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

describe("Content Standard v2 fixtures and guard checks", () => {
  const passingFiles = [
    "procedure-quadratics.json",
    "concept-electric-current.json",
    "interpretation-household-budget.json",
    "skill-graphic-design-contrast.json",
  ];

  for (const name of passingFiles) {
    it(`passing fixture ${name} validates cleanly at standard 2`, () => {
      const problems = validateTopicFileV2(readJson(path.join(FIXTURES_DIR, name)));
      expect(problems).toEqual([]);
    });
  }

  const failingCases: ReadonlyArray<readonly [string, RegExp]> = [
    ["bad-model-mismatch.json", /does not match knowledgeType/],
    ["bad-missing-blankable.json", /blankable step\/move/],
    ["bad-walkthrough-moves.json", /walkthrough move/],
    ["bad-buggy-equals-key.json", /equals the correct key/],
    ["bad-unknown-flaw-tag.json", /flawTag/],
    ["bad-unknown-sentence-id.json", /unknown sentenceId/],
    ["bad-missing-route.json", /missing explanation route/],
    ["bad-role-minimums.json", /transfer: true/],
    ["bad-skill-safety-note.json", /safetyNote is required/],
    ["bad-missing-source.json", /source is required/],
    ["bad-placeholder.json", /<<\.\.\.>> template placeholder/],
    ["bad-animation-part-id.json", /unrecognized key|animationPartId/i],
  ];

  for (const [file, pattern] of failingCases) {
    it(`failing fixture ${file} is rejected by the matching v2 check`, () => {
      const problems = validateTopicFileV2(readJson(path.join(FAILING_DIR, file)));
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.join("\n")).toMatch(pattern);
    });
  }

  it("every blank template in docs/content-templates/ fails the placeholder check until filled", () => {
    for (const file of [
      "procedure.template.json",
      "concept.template.json",
      "interpretation.template.json",
      "skill.template.json",
    ]) {
      const problems = validateTopicFileV2(readJson(path.join(TEMPLATES_DIR, file)));
      expect(problems.join("\n")).toMatch(/<<\.\.\.>> template placeholder/);
    }
  });
});
