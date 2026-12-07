import fs from "node:fs";
import path from "node:path";
import { topicFileJsonSchema } from "../packages/contracts/src/index";

/**
 * `pnpm content:schema`: writes the topic file's JSON Schema (content standard v1) to
 * packages/contracts/schema/topic-file.schema.json. A test fails when the committed file is stale.
 */
const target = path.join(
  process.cwd(),
  "packages",
  "contracts",
  "schema",
  "topic-file.schema.json",
);
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, `${JSON.stringify(topicFileJsonSchema(), null, 2)}\n`);
process.stdout.write(`content:schema: wrote ${path.relative(process.cwd(), target)}\n`);
