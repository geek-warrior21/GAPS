import type { MessageRef } from "@gaps/contracts";
import messages from "@/messages/en.json" with { type: "json" };

/** The en.json string at a dotted key path, or undefined. */
function lookup(key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

/**
 * Learner text the server sends in a successful response (Session 9): the en.json key path and its
 * parameters. Throws on a key en.json does not have, so a typo fails its test, not a learner.
 */
export function messageRef(key: string, params: Readonly<Record<string, string>> = {}): MessageRef {
  if (lookup(key) === undefined) throw new Error(`en.json has no string at ${key}`);
  return { key, params: { ...params } };
}

/** The text of a ref, parameters filled in: what the response's plain text field carries. */
export function refText(ref: MessageRef): string {
  const template = lookup(ref.key);
  if (template === undefined) throw new Error(`en.json has no string at ${ref.key}`);
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => ref.params[name] ?? whole);
}
