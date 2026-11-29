import type {
  BossBattleInfoDto,
  ConceptItemDto,
  ConceptsResponse,
  GapMapResponse,
  HomeDashboardResponse,
  UnitBossInfoDto,
  WorldDetailResponse,
  WorldMapResponse,
  WorldsHomeResponse,
} from "@gaps/contracts";

/**
 * Temporary Part B adapters bridging Worlds API payloads to V0.1 UI helpers
 * until Part C rebuilds Home, Worlds, World, Play, and My Map.
 */
export function toLegacyHomeDashboard(
  home: WorldsHomeResponse,
  worldMap?: WorldMapResponse | null,
): HomeDashboardResponse {
  const primaryWorld = home.worlds.find((w) => w.status === "active") ?? home.worlds[0];
  const focusId = home.continue?.next?.conceptId ?? primaryWorld?.next?.conceptId ?? "NONE";
  const focusTitle =
    home.continue?.next?.studentTitle ?? primaryWorld?.next?.studentTitle ?? "Next skill";
  const focusNode = worldMap?.nodes.find((n) => n.id === focusId);
  const dueReviews = (home.quest?.slots ?? [])
    .filter((s) => s.kind === "review" && s.conceptId)
    .map((s) => {
      const node = worldMap?.nodes.find((n) => n.id === s.conceptId);
      const fallbackTitle = s.title.replace(/^Review:\s*/i, "");
      return {
        id: s.slotId,
        conceptId: s.conceptId!,
        conceptTitle: node?.studentTitle ?? fallbackTitle,
        kind: "retention" as const,
        dueAt: new Date().toISOString(),
      };
    });

  const quest = home.quest ?? {
    id: "qst_empty",
    questDate: new Date().toISOString().slice(0, 10),
    status: "in_progress" as const,
    slots: [],
    completedAt: null,
  };

  return {
    student: {
      id: home.student.id,
      displayName: home.student.displayName,
      sparksTotal: home.student.sparksTotal,
      onboardedAt: home.student.onboardedAt ?? null,
      learnerLevel: home.student.learnerLevel ?? null,
    },
    focusConcept: {
      id: focusId,
      title: focusNode?.title ?? focusTitle,
      studentTitle: focusNode?.studentTitle ?? focusTitle,
      status: focusNode?.status ?? "not_assessed",
    },
    dailyQuest: quest,
    dueReviews,
    recentComebackCard: home.comebackCards[0] ?? null,
    activeSession: home.continue?.activeSession
      ? {
          id: home.continue.activeSession.id,
          mode: home.continue.activeSession.mode,
          focusConceptId: home.continue.activeSession.focusConceptId ?? null,
          lessonId: home.continue.activeSession.lessonId ?? null,
          stepSeq: home.continue.activeSession.stepSeq,
        }
      : null,
  };
}

export function toLegacyGapMapResponse(map: WorldMapResponse): GapMapResponse {
  let demonstratedCount = 0;
  let retainedCount = 0;
  let needsSupportCount = 0;
  let developingCount = 0;
  let notAssessedCount = 0;

  const ownNodes = map.nodes.filter((n) => !n.isBridge);
  for (const n of ownNodes) {
    if (n.status === "demonstrated") demonstratedCount++;
    else if (n.status === "retained") retainedCount++;
    else if (n.status === "needs_support") needsSupportCount++;
    else if (n.status === "developing") developingCount++;
    else notAssessedCount++;
  }

  return {
    chapters: map.units.map((u) => ({
      id: u.id,
      strand: map.courseId,
      title: u.title,
      ord: u.ord,
    })),
    concepts: map.nodes.map((n) => ({
      id: n.id,
      chapterId: n.unitId,
      title: n.title,
      studentTitle: n.studentTitle,
      description: n.description,
      topoOrder: n.topoOrder,
      status: n.status,
      reliability:
        n.reliability === "supported"
          ? "high"
          : n.reliability === "stale" || n.reliability === "conflicting"
            ? "medium"
            : "missing",
      independentN: n.independentN,
      independentCorrectN: n.independentCorrectN,
      prereqIds: n.prereqIds,
    })),
    summary: {
      totalConcepts: ownNodes.length,
      demonstratedCount,
      retainedCount,
      needsSupportCount,
      developingCount,
      notAssessedCount,
    },
  };
}

export function toLegacyConceptsResponse(detail: WorldDetailResponse): ConceptsResponse {
  return {
    chapters: detail.units.map((u) => ({
      id: u.id,
      strand: detail.world.courseId,
      title: u.title,
      ord: u.ord,
      concepts: u.concepts.map((c) => ({
        id: c.id,
        chapterId: u.id,
        title: c.title,
        studentTitle: c.studentTitle,
        description: c.description,
        topoOrder: c.topoOrder,
        status: c.status as ConceptItemDto["status"],
      })),
    })),
  };
}

export function toLegacyBossDto(boss: UnitBossInfoDto): BossBattleInfoDto {
  return {
    chapterId: boss.unitId,
    name: boss.name,
    title: boss.title,
    unlocked: boss.unlocked,
    unlockRule: boss.unlockRule,
    status: boss.status,
    totalConcepts: boss.totalConcepts,
    developingOrMasteredCount: boss.developingOrMasteredCount,
    lastResult: boss.lastResult ?? null,
  };
}
