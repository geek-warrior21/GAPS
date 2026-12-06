import { z } from "zod";
import type { LlmPurpose } from "./types";

/**
 * Structured output (Session 11). Roles that return JSON send `response_format: json_schema`,
 * generated from their Zod contract. The validator (V01–V17) and the Zod parse after the reply are
 * unchanged: the schema only steers the model. `LLM_JSON_SCHEMA_<PURPOSE>=false` turns it off for a
 * role (then `json_object`, which both ISOQUANT models also accept). A contract that does not
 * convert cleanly (a cycle, or a type JSON Schema cannot express) uses `json_object`. The input
 * side of the contract is converted (what the model writes, before any transform).
 */

export const JSON_SCHEMA_PURPOSES: readonly LlmPurpose[] = [
  "plan",
  "plan_repair",
  "topic_gate",
  "topic_map",
  "author",
  "solve_check",
  "solve_check_writer",
  "critic",
];

export type ResponseFormat =
  | {
      readonly type: "json_schema";
      readonly json_schema: { readonly name: string; readonly schema: Record<string, unknown> };
    }
  | { readonly type: "json_object" };

const converted = new WeakMap<z.ZodType<unknown>, Record<string, unknown> | null>();

/** The JSON Schema for a contract (what the model must produce), or null if it does not convert. */
export function contractJsonSchema(schema: z.ZodType<unknown>): Record<string, unknown> | null {
  if (converted.has(schema)) return converted.get(schema) ?? null;
  let out: Record<string, unknown> | null;
  try {
    const json = z.toJSONSchema(schema, { unrepresentable: "throw", cycles: "throw", io: "input" });
    const { $schema: _drop, ...rest } = json as Record<string, unknown>;
    void _drop;
    out = rest;
  } catch {
    out = null;
  }
  converted.set(schema, out);
  return out;
}

/** Whether json_schema is on for a role (LLM_JSON_SCHEMA_<PURPOSE>, default on). */
export function jsonSchemaEnabled(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!JSON_SCHEMA_PURPOSES.includes(purpose)) return false;
  return env[`LLM_JSON_SCHEMA_${purpose.toUpperCase()}`]?.trim().toLowerCase() !== "false";
}

/** The response_format for a JSON role: json_schema from its contract, else json_object. */
export function roleResponseFormat(
  purpose: LlmPurpose,
  contract: z.ZodType<unknown>,
  env: Record<string, string | undefined> = process.env,
): ResponseFormat | undefined {
  if (!JSON_SCHEMA_PURPOSES.includes(purpose)) return undefined;
  const schema = jsonSchemaEnabled(purpose, env) ? contractJsonSchema(contract) : null;
  return schema
    ? { type: "json_schema", json_schema: { name: `gaps_${purpose}`, schema } }
    : { type: "json_object" };
}
