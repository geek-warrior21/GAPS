import type { AttemptMode, AttemptOutcome, EvidenceGrade, MoveFamily } from "@gaps/contracts/intel";

export interface PedagogyTraceItem {
  readonly kind: "move" | "attempt" | "reflect";
  readonly at: string;
  readonly seq?: number;
  readonly sessionId: string;
  readonly unitId: string;
  readonly conceptId: string;
  readonly mode: AttemptMode;
  readonly moveFamily?: MoveFamily;
  readonly outcome?: AttemptOutcome;
  readonly assistance?: 0 | 1 | 2 | 3;
  /** Explicit grade (D-I1); `null` or absent means unknown and is never counted. */
  readonly evidenceGrade?: EvidenceGrade | null;
  readonly helpedMostChoice?: "picture" | "everyday" | "steps" | "example" | "hint";
}

export interface ProjectedPedagogyStat {
  readonly unitId: string;
  readonly move: MoveFamily;
  readonly tried: number;
  readonly followedByIndependentCorrect: number;
}

export interface ProjectedSelfReport {
  readonly picture: number;
  readonly everyday: number;
  readonly steps: number;
  readonly example: number;
  readonly hint: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function mapActionToMoveFamily(
  action: string,
  opts?: { readonly route?: string; readonly hasVisual?: boolean; readonly isAiRephrase?: boolean },
): MoveFamily | null {
  switch (action) {
    case "PREVIEW":
      return "PREVIEW_HOOK";
    case "REFLECT":
      return "REFLECT";
    case "REVIEW_PREREQUISITE":
      return "PREREQ_LOOP";
    case "VISUALIZE":
      return "VISUALIZE";
    case "WORKED_EXAMPLE":
      return opts?.hasVisual ? "WORKED_EXAMPLE_VISUAL" : "WORKED_EXAMPLE";
    case "GIVE_HINT":
      return opts?.hasVisual ? "HINT_VISUAL" : "HINT_TEXT";
    case "EXPLAIN":
      if (opts?.isAiRephrase || opts?.route === "rephrase") return "EXPLAIN_REPHRASE_AI";
      if (opts?.route === "refutation" || opts?.route === "misconception")
        return "EXPLAIN_REFUTATION";
      if (opts?.route === "picture") return "EXPLAIN_PICTURE";
      if (opts?.route === "steps") return "EXPLAIN_STEPS";
      return "EXPLAIN_EVERYDAY";
    default:
      return null;
  }
}

/**
 * Pure 30-day rolling projection of pedagogy effectiveness per §A14:
 * A move "succeeds" when the student's next independent attempt (assistance 0)
 * on the same concept in the same session within 5 checked attempts after the move
 * is correct, and "fails" when incorrect. Boss battles and Quick Check never count.
 */
export function projectPedagogyStats(
  events: readonly PedagogyTraceItem[],
  now: Date | string,
  windowDays = 30,
): {
  readonly stats: readonly ProjectedPedagogyStat[];
  readonly selfReport: ProjectedSelfReport;
} {
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const cutoffMs = nowMs - windowDays * DAY_MS;

  const recent = events
    .filter(
      (ev) => Date.parse(ev.at) >= cutoffMs && ev.mode !== "boss" && ev.mode !== "quick_check",
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.seq ?? 0) - (b.seq ?? 0));

  const counts = new Map<string, { unitId: string; move: MoveFamily; tried: number; ok: number }>();
  const selfReport = { picture: 0, everyday: 0, steps: 0, example: 0, hint: 0 };

  for (let i = 0; i < recent.length; i++) {
    const ev = recent[i]!;
    if (ev.kind === "reflect" && ev.helpedMostChoice) {
      selfReport[ev.helpedMostChoice] += 1;
      continue;
    }
    if (ev.kind !== "move" || !ev.moveFamily) continue;

    let checkedSeen = 0;
    let outcome: "correct" | "incorrect" | null = null;
    for (let j = i + 1; j < recent.length; j++) {
      const next = recent[j]!;
      if (next.sessionId !== ev.sessionId || next.conceptId !== ev.conceptId) continue;
      if (next.kind !== "attempt") continue;
      if (next.outcome !== "correct" && next.outcome !== "incorrect") continue;
      checkedSeen += 1;
      if (checkedSeen > 5) break;
      if (next.assistance === 0 && (next.evidenceGrade === "E1" || next.evidenceGrade === "E2")) {
        outcome = next.outcome;
        break;
      }
    }

    if (outcome !== null) {
      const key = `${ev.unitId}|${ev.moveFamily}`;
      const existing = counts.get(key) ?? {
        unitId: ev.unitId,
        move: ev.moveFamily,
        tried: 0,
        ok: 0,
      };
      existing.tried += 1;
      if (outcome === "correct") existing.ok += 1;
      counts.set(key, existing);
    }
  }

  return {
    stats: [...counts.values()].map((c) => ({
      unitId: c.unitId,
      move: c.move,
      tried: c.tried,
      followedByIndependentCorrect: c.ok,
    })),
    selfReport,
  };
}
