import {
  BANNED_BRANDS,
  BANNED_PHRASES,
  topicFileJsonSchema,
} from "../packages/contracts/src/index";

/**
 * Session 16: the generated parts of docs/authoring/MASTER_PROMPT.md (the banned-phrase list, the
 * example topic and the JSON Schema), so the prompt a founder pastes into a chat always matches
 * the checks. `pnpm content:schema` writes them; a test fails when the committed prompt is stale.
 */

export const MASTER_PROMPT_PATH = "docs/authoring/MASTER_PROMPT.md";
export const EXAMPLE_TOPIC_PATH = "content/catalog/examples/class-6-mensuration.json";

function fill(text: string, name: string, body: string): string {
  const start = `<!-- generated:${name} -->`;
  const end = `<!-- /generated:${name} -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from < 0 || to < from) throw new Error(`${MASTER_PROMPT_PATH}: no ${start} … ${end} block`);
  return `${text.slice(0, from + start.length)}\n<!-- prettier-ignore-start -->\n${body}\n<!-- prettier-ignore-end -->\n${text.slice(to)}`;
}

/** The master prompt with its generated blocks filled from the current code and example. */
export function renderMasterPrompt(template: string, exampleJson: string): string {
  const banned =
    BANNED_PHRASES.map((p) => `"${p}"`).join(", ") +
    `.\n\nBrand names the check knows (avoid all brands, not only these): ${BANNED_BRANDS.join(", ")}.`;
  const example = JSON.stringify(JSON.parse(exampleJson) as unknown, null, 1);
  const schema = JSON.stringify(topicFileJsonSchema());
  let out = fill(template, "banned", banned);
  out = fill(out, "example", "```json\n" + example + "\n```");
  out = fill(out, "schema", "```json\n" + schema + "\n```");
  return out;
}
