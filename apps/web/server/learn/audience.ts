import type { MessageRef } from "@gaps/contracts";
import { messageRef } from "../message-ref";
import { audienceFor, type AudienceBand } from "@gaps/contracts";
import { eq, users, type DbClient } from "@gaps/db";
import messages from "../../messages/en.json" with { type: "json" };

/**
 * E3.5 (founder decision B5): adult tone. Adults (18+) get plainer lines, no exclamation marks and
 * small celebrations. Children and teens keep the current copy. The band is derived from the stored
 * birth year and month on every request and never stored or sent anywhere but this learner's screen.
 */
export async function getLearnerAudience(studentId: string, db: DbClient): Promise<AudienceBand> {
  const [row] = await db
    .select({ birthYear: users.birthYear, birthMonth: users.birthMonth })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  return audienceFor({ birthYear: row?.birthYear ?? null, birthMonth: row?.birthMonth ?? null });
}

/** The kind line for a restricted typed topic, by audience band (E3 follow-up, founder copy). */
export function restrictedTopicLine(band: AudienceBand): string {
  return messages.audience.restrictedTopicLine[band];
}

/** The restricted-topic line as an en.json key (Session 9). */
export function restrictedTopicRef(band: AudienceBand): MessageRef {
  return messageRef(`audience.restrictedTopicLine.${band}`);
}

const ADULT_LINES: Readonly<Record<string, string>> = messages.audience.adultLines;

/** The adult version of a learner-facing line: a reviewed variant, else no exclamation marks. */
export function adultLine(line: string): string {
  const mapped = ADULT_LINES[line];
  if (mapped !== undefined) return mapped;
  return line.replace(/!+/g, ".").replace(/\.\.+/g, ".");
}

const TONED_COMPONENTS = new Set([
  "celebrate.moment",
  "summary.card",
  "feedback.panel",
  "nudge.toast",
]);
const TONED_FIELDS = new Set(["line", "headline", "heading", "note", "message"]);

/** Tones only the line-like fields (never titles, answers or content ids). */
function toneStrings(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toneStrings);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = TONED_FIELDS.has(k) && typeof v === "string" ? adultLine(v) : toneStrings(v);
  }
  return out;
}

function walk(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(walk);
  if (!value || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  if (typeof obj.c === "string" && TONED_COMPONENTS.has(obj.c)) {
    const props = (obj.props ?? {}) as Record<string, unknown>;
    return {
      ...obj,
      props: {
        ...(toneStrings(props) as Record<string, unknown>),
        ...(obj.c === "celebrate.moment" && "intensity" in props ? { intensity: "small" } : {}),
      },
      ...(obj.content !== undefined ? { content: toneStrings(obj.content) } : {}),
    };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = walk(v);
  return out;
}

/** Applies the adult voice to a session response's screens; other bands are returned unchanged. */
export function toneForAudience<T>(result: T, audience: AudienceBand): T {
  if (audience !== "adult") return result;
  return walk(result) as T;
}
