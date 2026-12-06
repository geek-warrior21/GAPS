import serverErrors from "@/messages/groups/serverErrors.json";

/** An API error body: `messageKey` names the en.json text ("serverErrors.worldGettingReady"). */
export interface ApiErrorBody {
  readonly code?: string;
  readonly message?: string;
  readonly messageKey?: string;
}

type Group = Readonly<Record<string, string>>;

/**
 * The text a screen shows for an API error: en.json text for the error's `messageKey` (from the
 * serverErrors group, or another group the screen already loads, such as `worlds`), else the
 * server's message, else the screen's fallback.
 */
export function serverErrorText(
  error: ApiErrorBody | null | undefined,
  fallback: string,
  groups: Readonly<Record<string, Group>> = {},
): string {
  const key = error?.messageKey;
  if (key) {
    const [group, name] = key.split(".", 2);
    const source: Group | undefined =
      group === "serverErrors" ? (serverErrors as Group) : group ? groups[group] : undefined;
    const text = name ? source?.[name] : undefined;
    if (text) return text;
  }
  return error?.message || fallback;
}
