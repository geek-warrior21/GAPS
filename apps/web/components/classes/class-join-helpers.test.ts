import { describe, expect, it } from "vitest";
import {
  CLASS_CODE_ALPHABET as CONTRACT_ALPHABET,
  CLASS_CODE_LENGTH as CONTRACT_LENGTH,
} from "@gaps/contracts";
import { FORBIDDEN_NEGATIVE_WORDS } from "../../../../scripts/guards/copy";
import {
  CLASS_CODE_ALPHABET,
  CLASS_CODE_LENGTH,
  CLASS_JOIN_COPY,
  classJoinErrorCopy,
  fillTemplate,
  isCompleteClassCode,
  joinPathFor,
  normalizeClassCodeInput,
} from "./class-join-helpers";

describe("class code entry helpers", () => {
  it("uses the contract's class-code alphabet and length", () => {
    expect(CLASS_CODE_ALPHABET).toBe(CONTRACT_ALPHABET);
    expect(CLASS_CODE_LENGTH).toBe(CONTRACT_LENGTH);
  });

  it("uppercases, drops characters outside the class-code alphabet and stops at 6", () => {
    expect(normalizeClassCodeInput("ab c-d2 9xyz")).toBe("ABCD29");
    expect(normalizeClassCodeInput("o0i1l")).toBe("L");
    expect(isCompleteClassCode("ABCD29")).toBe(true);
    expect(isCompleteClassCode("ABCD2")).toBe(false);
    expect(isCompleteClassCode("abcd29")).toBe(false);
  });

  it("maps every join error to calm copy, with the exact CLASS_NOT_FOUND sentence", () => {
    expect(classJoinErrorCopy("CLASS_NOT_FOUND")).toBe(
      "We couldn't find a class with that code. Check it with your teacher.",
    );
    for (const code of [
      "CLASS_FULL",
      "ALREADY_IN_CLASS",
      "RATE_LIMITED",
      "NOT_SELF_SIGNUP",
      null,
    ]) {
      const text = classJoinErrorCopy(code);
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(FORBIDDEN_NEGATIVE_WORDS);
    }
    expect(classJoinErrorCopy("SOMETHING_ELSE")).toBe(CLASS_JOIN_COPY.errors.generic);
  });

  it("uses the agreed notice and removal copy", () => {
    expect(CLASS_JOIN_COPY.notice).toBe(
      "Your teacher will see how you're doing in school subjects like the ones your class learns. They won't see the topics you explore on your own. You can leave the class anytime in Profile.",
    );
    expect(fillTemplate(CLASS_JOIN_COPY.removedNotice, { className: "9B" })).toBe(
      "You're no longer in 9B. Your worlds and progress are all still here.",
    );
    expect(CLASS_JOIN_COPY.profile.leaveBody).toContain("Your progress stays with you");
    expect(joinPathFor("ABCD29")).toBe("/join/ABCD29");
  });
});
