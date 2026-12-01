import type { QuestDto, ResolvedScreenDto, UnitBossInfoDto } from "@gaps/contracts";
import { SPARK_MILESTONES } from "@gaps/domain";

export interface SparksMilestoneProgress {
  readonly sparksTotal: number;
  readonly targetMilestone: number;
  readonly remaining: number;
  readonly accessoryName: string;
  readonly allUnlocked: boolean;
  readonly percent: number;
}

export interface BossWorldMeta {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly colour: string;
}

const ACCESSORY_BY_MILESTONE: Readonly<Record<number, string>> = {
  100: "star pin",
  250: "notebook charm",
  500: "honey crown",
  1000: "spark badge",
  2000: "grand crown",
};

export function toIstDateString(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Determines whether a boss battle's latest attempt timestamp occurred today in Asia/Kolkata. */
export function wasBossPlayedTodayIst(
  boss: Pick<UnitBossInfoDto, "lastResult">,
  now: Date = new Date(),
): boolean {
  if (!boss.lastResult?.at) return false;
  const parsed = new Date(boss.lastResult.at);
  if (Number.isNaN(parsed.getTime())) return false;
  return toIstDateString(parsed) === toIstDateString(now);
}

/**
 * Computes next Sparks milestone target, remaining sparks, and accessory name
 * strictly from SPARK_MILESTONES ([100, 250, 500, 1000, 2000]).
 */
export function getSparksMilestoneProgress(sparksTotal: number): SparksMilestoneProgress {
  const next = SPARK_MILESTONES.find((m) => sparksTotal < m);
  if (!next) {
    const top = SPARK_MILESTONES[SPARK_MILESTONES.length - 1] ?? 2000;
    return {
      sparksTotal,
      targetMilestone: top,
      remaining: 0,
      accessoryName: ACCESSORY_BY_MILESTONE[top] ?? "grand crown",
      allUnlocked: true,
      percent: 100,
    };
  }
  const remaining = Math.max(0, next - sparksTotal);
  const percent = Math.min(100, Math.max(0, Math.round((sparksTotal / next) * 100)));
  return {
    sparksTotal,
    targetMilestone: next,
    remaining,
    accessoryName: ACCESSORY_BY_MILESTONE[next] ?? "crown",
    allUnlocked: false,
    percent,
  };
}

/** Derives stable visual boss character key from a unit identifier without hardcoding domain copy. */
export function resolveBossArtKey(unitId: string, ordIndex = 0): string {
  const upper = unitId.trim().toUpperCase();
  if (upper === "A" || upper.endsWith("_A") || upper.endsWith("-A")) return "A";
  if (upper === "B" || upper.endsWith("_B") || upper.endsWith("-B")) return "B";
  if (upper === "C" || upper.endsWith("_C") || upper.endsWith("-C")) return "C";
  return ["A", "B", "C", "GENERIC"][ordIndex % 4] ?? "GENERIC";
}

/**
 * Formats the API's unlockRule into calm student-facing plain copy using API-supplied
 * unitTitle without importing curated catalog modules.
 */
export function formatBossUnlockCopy(
  boss: Pick<UnitBossInfoDto, "unitTitle" | "unlockRule" | "developingOrMasteredCount">,
): string {
  const reqMatch = /(\d+)\s+of\s+(\d+)/i.exec(boss.unlockRule);
  if (reqMatch) {
    const requiredCount = Number(reqMatch[1]);
    return `Wakes up when ${requiredCount} skills in ${boss.unitTitle} are Getting there or better. You have ${boss.developingOrMasteredCount}.`;
  }
  return `${boss.unlockRule} You have ${boss.developingOrMasteredCount}.`;
}

/** A Play card, named by the registry component that draws it. */
export type PlayBlock =
  | { type: "game.quest_slot"; data: { quest: QuestDto } }
  | {
      type: "game.boss";
      data: {
        boss: UnitBossInfoDto;
        playedToday: boolean;
        artKey: string;
        worldMeta?: BossWorldMeta;
      };
    };

export function buildPlayBlocks(
  quest: QuestDto | null,
  bosses: readonly UnitBossInfoDto[],
  now: Date = new Date(),
  worldMetaById: Readonly<Record<string, BossWorldMeta>> = {},
): PlayBlock[] {
  const blocks: PlayBlock[] = [];
  if (quest) {
    blocks.push({ type: "game.quest_slot", data: { quest } });
  }
  bosses.forEach((boss, idx) => {
    blocks.push({
      type: "game.boss",
      data: {
        boss,
        playedToday: wasBossPlayedTodayIst(boss, now),
        artKey: resolveBossArtKey(boss.unitId, idx),
        worldMeta: worldMetaById[boss.worldId],
      },
    });
  });
  return blocks;
}

/** The one-component screen that draws a Play card through the registry. */
export function playBlockScreen(block: PlayBlock): ResolvedScreenDto {
  if (block.type === "game.quest_slot") {
    return {
      mood: "playful",
      components: [{ c: "game.quest_slot", v: 1, props: {}, content: { quest: block.data.quest } }],
    };
  }
  return bossCardScreen(block.data);
}

/** A Boss Battle card as a registry screen (Play page and a world's bosses section). */
export function bossCardScreen(data: {
  readonly boss: UnitBossInfoDto;
  readonly playedToday: boolean;
  readonly artKey: string;
  readonly worldMeta?: BossWorldMeta;
}): ResolvedScreenDto {
  return {
    mood: "playful",
    components: [
      {
        c: "game.boss",
        v: 1,
        props: { playedToday: data.playedToday },
        content: { boss: data.boss, artKey: data.artKey, worldMeta: data.worldMeta },
      },
    ],
  };
}
