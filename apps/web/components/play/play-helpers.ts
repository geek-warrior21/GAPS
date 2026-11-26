import type { BossBattleInfoDto, QuestDto } from "@gaps/contracts";
import { CHAPTERS } from "@gaps/content";
import { SPARK_MILESTONES } from "@gaps/domain";
import { mapQuestSlotAppearance } from "@/components/home/home-helpers";

export interface SparksMilestoneProgress {
  readonly sparksTotal: number;
  readonly targetMilestone: number;
  readonly remaining: number;
  readonly accessoryName: string;
  readonly allUnlocked: boolean;
  readonly percent: number;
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

/**
 * Determines whether a boss battle's latest attempt timestamp occurred today in Asia/Kolkata.
 */
export function wasBossPlayedTodayIst(
  boss: Pick<BossBattleInfoDto, "lastResult">,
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

export function getChapterTitle(chapterId: string): string {
  return CHAPTERS.find((c) => c.id === chapterId)?.title ?? `Chapter ${chapterId}`;
}

/**
 * Formats the API's unlockRule into calm student-facing plain copy without recomputing
 * eligibility or inventing numbers not present in the API response.
 */
export function formatBossUnlockCopy(boss: BossBattleInfoDto): string {
  const chapterTitle = getChapterTitle(boss.chapterId);
  const reqMatch = /(\d+)\s+of\s+(\d+)/i.exec(boss.unlockRule);
  if (reqMatch) {
    const requiredCount = Number(reqMatch[1]);
    return `Wakes up when ${requiredCount} skills in ${chapterTitle} are Getting there or better. You have ${boss.developingOrMasteredCount}.`;
  }
  return `${boss.unlockRule} You have ${boss.developingOrMasteredCount}.`;
}

export function mapPlayQuestSlot(slot: QuestDto["slots"][number]) {
  return mapQuestSlotAppearance(slot.kind);
}

export type PlayBlock =
  | { type: "card.quest"; data: { quest: QuestDto } }
  | { type: "card.boss"; data: { boss: BossBattleInfoDto; playedToday: boolean } };

export function buildPlayBlocks(
  quest: QuestDto | null,
  bosses: readonly BossBattleInfoDto[],
  now: Date = new Date(),
): PlayBlock[] {
  const blocks: PlayBlock[] = [];
  if (quest) {
    blocks.push({ type: "card.quest", data: { quest } });
  }
  for (const boss of bosses) {
    blocks.push({
      type: "card.boss",
      data: {
        boss,
        playedToday: wasBossPlayedTodayIst(boss, now),
      },
    });
  }
  return blocks;
}
