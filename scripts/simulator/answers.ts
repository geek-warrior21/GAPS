import { format, type AnswerSpec } from "../../packages/domain/src/index";
import { deserializeAnswerSpec } from "../../apps/web/server/session/engine";

/**
 * The simulator reads the stored key the way a learner who "knows" the answer would type it.
 * Keys never leave the server in the app; the simulator runs in the server process.
 */
export function formatCorrectAnswer(rawSpec: unknown): string {
  const obj = (rawSpec ?? {}) as Record<string, unknown>;
  if (obj.kind === "choice" && typeof obj.key === "string") return obj.key;
  if (obj.kind === "multi_select" && Array.isArray(obj.key)) return JSON.stringify(obj.key);
  if (obj.kind === "order" && Array.isArray(obj.key)) return JSON.stringify(obj.key);
  if (obj.kind === "match" && obj.key && typeof obj.key === "object")
    return JSON.stringify(obj.key);
  if (obj.kind === "cloze" && Array.isArray(obj.blanks)) {
    return JSON.stringify((obj.blanks as string[][]).map((b) => b[0] ?? ""));
  }
  if (
    obj.kind === "quantity" &&
    typeof obj.value === "string" &&
    Array.isArray(obj.acceptedUnits)
  ) {
    return `${obj.value} ${String(obj.acceptedUnits[0] ?? "")}`.trim();
  }
  const spec: AnswerSpec = deserializeAnswerSpec(rawSpec);
  switch (spec.kind) {
    case "rational":
      return format(spec.value, spec.form === "mixed" ? "mixed" : "improper");
    case "integer":
      return spec.value.toString();
    case "decimal": {
      if (spec.value.n % spec.value.d === 0n) return (spec.value.n / spec.value.d).toString();
      return String(Number(spec.value.n) / Number(spec.value.d));
    }
    case "comparison":
    case "choice":
      return spec.value;
    case "order":
      return spec.value.map((r) => format(r, "improper")).join(", ");
  }
}

/** A plausible answer that is not the key (for misses). */
export function formatWrongAnswer(rawSpec: unknown, rng: () => number): string {
  const obj = (rawSpec ?? {}) as Record<string, unknown>;
  if (obj.kind === "choice" && Array.isArray(obj.options)) {
    const others = (obj.options as Array<{ id?: string }>)
      .map((o) => o.id)
      .filter((id): id is string => typeof id === "string" && id !== obj.key);
    if (others.length) return others[Math.floor(rng() * others.length)]!;
  }
  // Pack item kinds: a well-formed answer that is not the key (never an unparseable one).
  if (
    obj.kind === "quantity" &&
    typeof obj.value === "string" &&
    Array.isArray(obj.acceptedUnits)
  ) {
    const v = Number(obj.value);
    return `${Number.isFinite(v) ? v + 1 : 0} ${String(obj.acceptedUnits[0] ?? "")}`.trim();
  }
  if ((obj.kind === "order" || obj.kind === "multi_select") && Array.isArray(obj.key)) {
    const key = obj.key as unknown[];
    return JSON.stringify(
      obj.kind === "order" ? [...key].reverse() : key.slice(0, Math.max(0, key.length - 1)),
    );
  }
  if (obj.kind === "match" && obj.key && typeof obj.key === "object") {
    const entries = Object.entries(obj.key as Record<string, unknown>);
    if (entries.length >= 2) {
      const [a, b] = [entries[0]!, entries[1]!];
      return JSON.stringify({ ...Object.fromEntries(entries), [a[0]]: b[1], [b[0]]: a[1] });
    }
  }
  if (obj.kind === "cloze" && Array.isArray(obj.blanks)) {
    return JSON.stringify((obj.blanks as unknown[]).map(() => "not this"));
  }
  const spec = (() => {
    try {
      return deserializeAnswerSpec(rawSpec);
    } catch {
      return null;
    }
  })();
  if (spec?.kind === "choice") {
    const others = spec.options.map((o) => o.id).filter((id) => id !== spec.value);
    if (others.length) return others[Math.floor(rng() * others.length)]!;
  }
  if (spec?.kind === "comparison") return spec.value === "<" ? ">" : "<";
  return "999/1000";
}
