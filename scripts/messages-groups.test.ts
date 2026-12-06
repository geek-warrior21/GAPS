import { describe, expect, it } from "vitest";
import { checkGroupFiles, expectedGroupFiles } from "./messages-groups";

describe("messages:groups", () => {
  it("writes one file per en.json group, and the committed files match en.json", () => {
    const files = expectedGroupFiles({ worlds: { title: "Worlds" }, appName: "Gaps" });
    expect([...files.keys()]).toEqual(["worlds.json", "appName.json"]);
    expect(JSON.parse(files.get("worlds.json")!)).toEqual({ title: "Worlds" });
    expect(checkGroupFiles()).toEqual([]);
  });
});
