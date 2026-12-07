import fs from "node:fs";
import path from "node:path";
import { topicFileJsonSchema } from "../packages/contracts/src/index";
import { EXAMPLE_TOPIC_PATH, MASTER_PROMPT_PATH, renderMasterPrompt } from "./authoring-kit";

/**
 * `pnpm content:schema`: writes the topic file's JSON Schema (content standard v1) to
 * packages/contracts/schema/topic-file.schema.json, and fills the generated blocks of
 * docs/authoring/MASTER_PROMPT.md (banned phrases, the example topic, the schema). Tests fail
 * when either committed file is stale.
 */
const root = process.cwd();
const target = path.join(root, "packages", "contracts", "schema", "topic-file.schema.json");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, `${JSON.stringify(topicFileJsonSchema(), null, 2)}\n`);
process.stdout.write(`content:schema: wrote ${path.relative(root, target)}\n`);

const promptPath = path.join(root, MASTER_PROMPT_PATH);
fs.writeFileSync(
  promptPath,
  renderMasterPrompt(
    fs.readFileSync(promptPath, "utf8"),
    fs.readFileSync(path.join(root, EXAMPLE_TOPIC_PATH), "utf8"),
  ),
);
process.stdout.write(`content:schema: filled ${MASTER_PROMPT_PATH}\n`);
