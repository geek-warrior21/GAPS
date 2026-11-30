import { describe, expect, it } from "vitest";
import { verifyKeyed } from "./keyed";
import { verifyQuantity } from "./quantity";

describe("domain verify Phase I6 scaffolds", () => {
  it("explicitly marks keyed-1.0 and quantity-1.0 as scheduled for Phase I6", () => {
    expect(() => verifyKeyed({ kind: "choice", key: "a" }, "a")).toThrow("Phase I6");
    expect(() =>
      verifyQuantity({ kind: "quantity", value: "5", acceptedUnits: ["m"] }, "5 m"),
    ).toThrow("Phase I6");
  });
});
