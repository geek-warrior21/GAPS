import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BANNED_PHRASES, TopicFileSchema } from "../packages/contracts/src/index";
import { EXAMPLE_TOPIC_PATH, MASTER_PROMPT_PATH, renderMasterPrompt } from "./authoring-kit";

const ROOT = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

describe("authoring kit (Session 16)", () => {
  it("the committed master prompt carries the current schema, example and banned list (pnpm content:schema)", () => {
    const committed = read(MASTER_PROMPT_PATH);
    expect(committed).toBe(renderMasterPrompt(committed, read(EXAMPLE_TOPIC_PATH)));
    for (const phrase of BANNED_PHRASES) expect(committed).toContain(`"${phrase}"`);
  });

  it("the example embedded in the prompt is a valid topic file", () => {
    const committed = read(MASTER_PROMPT_PATH);
    const block = committed.split("<!-- generated:example -->")[1]!.split("```json\n")[1]!;
    const json = block.slice(0, block.indexOf("\n```"));
    expect(TopicFileSchema.safeParse(JSON.parse(json)).success).toBe(true);
  });
});
