import type { MessageRef } from "@gaps/contracts";

/** Message groups a screen has loaded, by group name (`{ solve: solveMessages }`). */
export type LoadedGroups = Readonly<Record<string, unknown>>;

/**
 * The en.json text for a key the server sent ("openTopic.gateNotATopic"), with its parameters
 * filled in, read from the groups this screen loads; `fallback` when the key is not among them.
 */
export function messageText(
  ref:
    | (Pick<MessageRef, "key"> & { readonly params?: Readonly<Record<string, string>> })
    | null
    | undefined,
  groups: LoadedGroups,
  fallback: string,
): string {
  if (!ref) return fallback;
  const [group, ...path] = ref.key.split(".");
  let node: unknown = group ? groups[group] : undefined;
  for (const part of path) {
    if (node === null || typeof node !== "object") return fallback;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== "string") return fallback;
  const params = ref.params ?? {};
  return node.replace(/\{(\w+)\}/g, (whole, name: string) => params[name] ?? whole);
}
