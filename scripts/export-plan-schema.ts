import fs from "node:fs";
import path from "node:path";
import {
  PlannerModeSchema,
  exportPlanJsonSchema,
  toPlanRegistryEntries,
} from "../packages/contracts/src/index";
import { ALL_COMPONENT_SPECS } from "../packages/registry/src/index";

const OUT_DIR = path.resolve(import.meta.dirname, "..", "packages/contracts/generated");
fs.mkdirSync(OUT_DIR, { recursive: true });

const registryEntries = toPlanRegistryEntries(ALL_COMPONENT_SPECS);

for (const mode of PlannerModeSchema.options) {
  const schema = exportPlanJsonSchema(mode, registryEntries);
  const outPath = path.join(OUT_DIR, `plan.${mode}.schema.json`);
  const serialized = `${JSON.stringify(schema, null, 2)}\n`;
  fs.writeFileSync(outPath, serialized, "utf8");
  const bytes = Buffer.byteLength(serialized, "utf8");
  process.stdout.write(`Wrote ${path.relative(process.cwd(), outPath)} (${bytes} bytes)\n`);
}
