import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DOMAIN_PHASE,
  POLICY_VERSION,
  VERIFIER_VERSION,
  beliefReducer,
  buildComebackCard,
  composeDailyQuest,
  composeMultiWorldDailyQuest,
  computeWorldProgress,
  decideNextAction,
  entryConcept,
  focusConcept,
  rational,
  verify,
} from "./index";

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (
      entry.isFile() &&
      entry.name.endsWith(".ts") &&
      !entry.name.endsWith(".test.ts") &&
      entry.name !== "test-fixtures.ts"
    ) {
      out.push(full);
    }
  }
  return out;
}

describe("@gaps/domain exports", () => {
  it("exports frozen spec version identifiers and core domain entrypoints", () => {
    expect(POLICY_VERSION).toBe("rules-1.0");
    expect(VERIFIER_VERSION).toBe("verify-1.0");
    expect(DOMAIN_PHASE).toBe(1);
    expect(typeof rational).toBe("function");
    expect(typeof verify).toBe("function");
    expect(typeof beliefReducer).toBe("function");
    expect(typeof entryConcept).toBe("function");
    expect(typeof focusConcept).toBe("function");
    expect(typeof computeWorldProgress).toBe("function");
    expect(typeof composeDailyQuest).toBe("function");
    expect(typeof composeMultiWorldDailyQuest).toBe("function");
    expect(typeof decideNextAction).toBe("function");
    expect(typeof buildComebackCard).toBe("function");
  });

  it("contains zero hardcoded subject or concept ID literals in domain source", () => {
    const srcDir = path.dirname(fileURLToPath(import.meta.url));
    for (const filePath of walkTsFiles(srcDir)) {
      const content = fs.readFileSync(filePath, "utf-8");
      expect(content, `Concept literal found in ${path.basename(filePath)}`).not.toMatch(
        /["'](?:MATH|SCI|GEN)-[A-Z0-9-]+["']/,
      );
    }
  });
});
