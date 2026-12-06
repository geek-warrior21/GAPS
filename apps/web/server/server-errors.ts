import messages from "@/messages/en.json" with { type: "json" };

/**
 * Learner-facing text the server sends with an error. Every string lives in en.json
 * (`serverErrors`), and error responses carry its key (`messageKey`, e.g.
 * "serverErrors.worldGettingReady") so the screen renders the text from its own messages group.
 * check:no-hardcoded-content refuses a sentence literal in a server error.
 */
export const SERVER_ERRORS = messages.serverErrors;
export type ServerErrorKey = keyof typeof SERVER_ERRORS;

/** en.json strings a server error may carry, by text: the key path the client looks up. */
const KEY_BY_TEXT: ReadonlyMap<string, string> = new Map([
  ...Object.entries(SERVER_ERRORS).map(([k, text]) => [text, `serverErrors.${k}`] as const),
  [messages.worlds.budgetExceeded, "worlds.budgetExceeded"],
  [messages.worlds.assignedStays, "worlds.assignedStays"],
]);

/** The en.json key for an error message, or null when the message is not learner copy. */
export function messageKeyFor(message: string): string | null {
  return KEY_BY_TEXT.get(message) ?? null;
}

/** Contracts name learner copy by key ("serverErrors.enterYourName"): the en.json text for it. */
export function textForKey(key: string): string | null {
  const [group, name] = key.split(".", 2);
  if (group !== "serverErrors" || !name || !(name in SERVER_ERRORS)) return null;
  return SERVER_ERRORS[name as ServerErrorKey];
}
