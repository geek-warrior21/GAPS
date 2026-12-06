import messages from "@/messages/en.json" with { type: "json" };

/**
 * Learner text the server puts in successful responses (screens it builds, fallbacks, stored
 * descriptions) lives in en.json `serverText` (Session 9); check:no-hardcoded-content refuses a
 * sentence literal in a response. Lines a screen must render itself travel as keys (message-ref.ts).
 */
export const SERVER_TEXT = messages.serverText;

/** Fills `{name}` placeholders in an en.json template. */
export function fillText(template: string, params: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => params[name] ?? whole);
}
