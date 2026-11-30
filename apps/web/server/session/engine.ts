import {
  CURRICULUM_TOPICS,
  EXPLANATIONS,
  LESSON_REGISTRY,
  TEMPLATES,
  generateItem,
  getConceptHeuristicMisconceptions,
  matchCuratedConceptByProblemText,
  type Template,
} from "@gaps/content";
import {
  type AnswerSpec,
  type Belief,
  type CheckedAttempt,
  type ConceptId,
  type ConceptNode,
  type DiagnosticState,
  type MisconceptionId,
  type MisconceptionMap,
  type MisconceptionValue,
  type QuickCheckState,
  type RationalAcceptKind,
  type RationalForm,
  type TeachingAction,
  MISCONCEPTION_CATALOG,
  POLICY_VERSION,
  buildComebackCard,
  composeMultiWorldDailyQuest,
  createDiagnostic,
  createQuickCheck,
  createRng,
  detectMisconception,
  focusConcept,
  makeId,
  rational,
  reconcileActiveMisconceptions,
  replayTransitions,
  selectAdaptiveActivity,
  stepDiagnostic,
  stepQuickCheck,
  toIstDateString,
  toPublicBelief,
  verify,
  type IdEntity,
} from "@gaps/domain";
import {
  and,
  asc,
  attempts,
  chapters,
  cohorts,
  conceptEdges,
  concepts as conceptsTable,
  courses,
  createStudentRepo,
  eq,
  featureFlags,
  findOrCreateItemInstance,
  getDb,
  getItemInstance,
  getStudentWorld,
  itemInstances,
  learningSessions,
  listCourses,
  listStudentWorlds,
  quests,
  sparksLedger,
  sql,
  users,
  type DbClient,
} from "@gaps/db";
import type {
  ComebackCardDto,
  ItemViewDto,
  LearningSessionDto,
  QuestDto,
  QuestSlot,
  RequestHelpRequest,
  RequestHelpResponse,
  RichTextDto,
  SolveInitRequest,
  SolveInitResponse,
  StartSessionRequest,
  StartSessionResponse,
  StepDto,
  SubmitAttemptRequest,
  SubmitAttemptResponse,
  UnitBossInfoDto,
  VisualSpecDto,
  WorldsHomeResponse,
} from "@gaps/contracts";
import { checkStudentAiPermission } from "../ai/gateway";
import { renderComebackMessage } from "../comeback";
import { generateDynamicItem } from "../dynamic-curriculum";
import { areDraftsServable, isContentServable } from "../runtime-policy";
import { getBankItems } from "../teaching/item-bank";
import { getCatalogSuggestions } from "../worlds/catalog";
import {
  computeWorldBossInfos,
  dbBeliefsToDomainMap,
  deriveStudentLevel,
  hasEnoughT1BossItems,
  isTemplateServable,
  loadCourseGraph,
  resolveUnitBossPersona,
  toDomainConcepts,
  type LoadedCourseGraph,
} from "../worlds/course-graph";
import { buildWorldSummaryDto, markWorldOpened } from "../worlds/service";

export class EngineError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "ENGINE_ERROR") {
    super(message);
    this.name = "EngineError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function generateDomainId(entity: IdEntity): string {
  const rng = createRng(Math.floor(Math.random() * 2147483647));
  return makeId(entity, Date.now(), rng);
}

export function serializeForDb(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "bigint") return obj.toString();
  if (Array.isArray(obj)) return obj.map(serializeForDb);
  if (typeof obj === "object") {
    const res: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      res[k] = serializeForDb(v);
    }
    return res;
  }
  return obj;
}

export function deserializeAnswerSpec(raw: unknown): AnswerSpec {
  if (!raw || typeof raw !== "object") return raw as AnswerSpec;
  const spec = raw as Record<string, unknown>;
  if (spec.kind === "rational") {
    const val = spec.value as { n: string | number; d: string | number };
    return {
      kind: "rational",
      value: rational(BigInt(val.n), BigInt(val.d)),
      accept: spec.accept as readonly RationalAcceptKind[] | undefined,
      form: (spec.form as RationalForm) ?? "any",
    };
  }
  if (spec.kind === "integer") {
    return {
      kind: "integer",
      value: BigInt(spec.value as string | number),
    };
  }
  if (spec.kind === "decimal") {
    const val = spec.value as { n: string | number; d: string | number };
    return {
      kind: "decimal",
      value: rational(BigInt(val.n), BigInt(val.d)),
    };
  }
  return spec as unknown as AnswerSpec;
}

export function deserializeMisconceptions(raw: unknown): MisconceptionMap {
  if (!raw || typeof raw !== "object") return {};
  const map: MisconceptionMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v && typeof v === "object" && "n" in v && "d" in v) {
      const ratObj = v as { n: string | number; d: string | number };
      map[k as MisconceptionId] = rational(BigInt(ratObj.n), BigInt(ratObj.d));
    } else {
      map[k as MisconceptionId] = v as MisconceptionValue;
    }
  }
  return map;
}

function findStaticTemplatesForConcept(conceptId: string): readonly Template<unknown>[] {
  const all = TEMPLATES.filter((t) => t.conceptId === conceptId);
  if (all.length === 0) return [];
  const servable = all.filter(isTemplateServable);
  if (servable.length === 0) {
    throw new EngineError("Practice for this topic is not available yet.", 404);
  }
  return servable;
}

interface ConceptDbRecord {
  readonly id: string;
  readonly chapterId: string;
  readonly title: string;
  readonly studentTitle: string;
  readonly description: string;
  readonly courseId: string;
  readonly courseKind: string;
  readonly courseTitle: string;
}

async function getConceptDbRecord(
  db: DbClient,
  conceptId: string,
): Promise<ConceptDbRecord | null> {
  const rows = await db
    .select({
      id: conceptsTable.id,
      chapterId: conceptsTable.chapterId,
      title: conceptsTable.title,
      studentTitle: conceptsTable.studentTitle,
      description: conceptsTable.description,
      courseId: chapters.courseId,
      courseKind: courses.kind,
      courseTitle: courses.studentTitle,
    })
    .from(conceptsTable)
    .innerJoin(chapters, eq(conceptsTable.chapterId, chapters.id))
    .innerJoin(courses, eq(chapters.courseId, courses.id))
    .where(eq(conceptsTable.id, conceptId))
    .limit(1);
  return rows[0] ?? null;
}

function buildGenericExplanation(concept: Pick<ConceptDbRecord, "studentTitle" | "description">): {
  readonly picture: RichTextDto;
  readonly everyday: RichTextDto;
  readonly steps: RichTextDto;
} {
  return {
    picture: [{ t: "text", v: `Think about ${concept.studentTitle}: ${concept.description}` }],
    everyday: [
      {
        t: "text",
        v: `Notice how ${concept.studentTitle} works in real examples: ${concept.description}`,
      },
    ],
    steps: [
      {
        t: "text",
        v: `Check one key idea in ${concept.studentTitle} step by step: ${concept.description}`,
      },
    ],
  };
}

/**
 * Resolves or creates a playable item step for a concept:
 * - Concepts with static T1 templates in @gaps/content use reviewed parameterized T1 items.
 * - Concepts from curated courses without T1 templates (e.g. interactive lessons / bank items) or
 *   generated open-topic courses build a structured choice item via bank, authored lesson check,
 *   or DynamicCurriculum fallback.
 */
export async function createStepFromItem(
  db: DbClient,
  conceptId: ConceptId,
  stepSeq: number,
  preferredTemplateId?: string,
  context: "learn" | "review" | "quest" | "boss" | "quick_check" | "diagnostic" = "learn",
  targetDiff?: 1 | 2 | 3,
  studentId?: string,
): Promise<{ itemInstanceId: string; step: StepDto }> {
  const staticTemplates = findStaticTemplatesForConcept(conceptId);

  if (staticTemplates.length > 0) {
    let template: Template<unknown>;
    if (preferredTemplateId) {
      const found = staticTemplates.find((t) => t.id === preferredTemplateId);
      template = found ?? staticTemplates[Math.floor(Math.random() * staticTemplates.length)]!;
    } else if (targetDiff !== undefined) {
      const matchingDiff = staticTemplates.filter((t) => t.difficulty === targetDiff);
      template =
        matchingDiff.length > 0
          ? matchingDiff[Math.floor(Math.random() * matchingDiff.length)]!
          : staticTemplates[Math.floor(Math.random() * staticTemplates.length)]!;
    } else {
      template = staticTemplates[Math.floor(Math.random() * staticTemplates.length)]!;
    }

    const seed = Math.floor(Math.random() * 100000) + 1;
    const gen = generateItem(template, seed);
    const itemId = generateDomainId("itemInstance");

    const createdItem = await findOrCreateItemInstance(db, {
      id: itemId,
      templateId: template.id,
      templateVersion: template.version,
      seed,
      conceptId,
      prompt: serializeForDb(gen.prompt),
      answer: serializeForDb(gen.answer),
      misconceptionAnswers: serializeForDb(gen.misconceptions) as Record<string, unknown>,
      hints: serializeForDb(gen.hints),
      workedExample: serializeForDb(gen.workedExample),
      visual: serializeForDb(gen.visual) ?? null,
    });

    const step: StepDto = {
      kind: "item",
      stepSeq,
      context,
      item: {
        id: createdItem.id,
        conceptId,
        prompt: createdItem.prompt as RichTextDto,
        input: serializeForDb(gen.input) as ItemViewDto["input"],
        visual: (createdItem.visual as VisualSpecDto) ?? undefined,
      },
      help: context === "boss" ? [] : ["hint", "explain", "worked_example"],
    };

    return { itemInstanceId: createdItem.id, step };
  }

  // Never serve non-T1 items in boss battles
  if (context === "boss") {
    throw new EngineError("Boss battles require T1 exact or keyed items", 404, "NO_T1_BOSS_ITEMS");
  }

  // Fallback 1: authored assessment items in item-bank (if servable under runtime policy)
  const bankItems = getBankItems(conceptId);
  if (bankItems.length > 0 && areDraftsServable()) {
    const picked = bankItems[Math.floor(Math.random() * bankItems.length)]!;
    const choices = picked.choices.map((c) => ({
      id: c.id,
      label: [{ t: "text" as const, v: c.text }],
    }));
    const answerSpec: AnswerSpec = {
      kind: "choice",
      value: picked.correctChoiceId,
      options: choices,
    };
    const itemId = generateDomainId("itemInstance");
    const createdItem = await findOrCreateItemInstance(db, {
      id: itemId,
      templateId: picked.templateId,
      templateVersion: 1,
      seed: picked.seed,
      conceptId,
      prompt: [{ t: "text", v: picked.prompt }],
      answer: serializeForDb(answerSpec),
      misconceptionAnswers: {},
      hints: [[{ t: "text", v: picked.explanation }]],
      workedExample: {
        steps: [[{ t: "text", v: picked.explanation }]],
        result: [{ t: "text", v: `Look carefully at how each part fits together.` }],
      },
      visual: null,
    });

    const step: StepDto = {
      kind: "item",
      stepSeq,
      context,
      item: {
        id: createdItem.id,
        conceptId,
        prompt: createdItem.prompt as RichTextDto,
        input: { kind: "choice", choices },
      },
      help: ["hint", "explain", "worked_example"],
    };
    return { itemInstanceId: createdItem.id, step };
  }

  // Fallback 2: authored lesson check activities mapped to this conceptId
  const matchingTopic = CURRICULUM_TOPICS.find((t) => t.conceptId === conceptId);
  const matchingLesson = matchingTopic ? LESSON_REGISTRY[matchingTopic.defaultLessonId] : undefined;
  if (matchingLesson && isContentServable(matchingLesson.review)) {
    const checkAct = matchingLesson.activities.find(
      (a) => a.config.type === "independent_check" && a.config.questionType === "choice",
    );
    const predictAct = matchingLesson.activities.find(
      (a) => a.config.type === "predict_and_observe",
    );
    if (checkAct && checkAct.config.type === "independent_check" && checkAct.config.choices) {
      const cfg = checkAct.config;
      const choices = cfg.choices!.map((c) => ({
        id: c.id,
        label: [{ t: "text" as const, v: c.text }],
      }));
      const answerSpec: AnswerSpec = {
        kind: "choice",
        value: cfg.correctAnswer,
        options: choices,
      };
      const itemId = generateDomainId("itemInstance");
      const createdItem = await findOrCreateItemInstance(db, {
        id: itemId,
        templateId: `tpl_lesson_check_${conceptId}`,
        templateVersion: 1,
        seed: 1,
        conceptId,
        prompt: [{ t: "text", v: cfg.prompt }],
        answer: serializeForDb(answerSpec),
        misconceptionAnswers: {},
        hints: [[{ t: "text", v: cfg.explanation }]],
        workedExample: {
          steps: [[{ t: "text", v: cfg.explanation }]],
          result: [{ t: "text", v: "Use this rule to check your reasoning or solution." }],
        },
        visual: null,
      });
      return {
        itemInstanceId: createdItem.id,
        step: {
          kind: "item",
          stepSeq,
          context,
          item: {
            id: createdItem.id,
            conceptId,
            prompt: createdItem.prompt as RichTextDto,
            input: { kind: "choice", choices },
          },
          help: ["hint", "explain", "worked_example"],
        },
      };
    }
    if (predictAct && predictAct.config.type === "predict_and_observe") {
      const cfg = predictAct.config;
      const expectedChoice =
        cfg.predictionChoices.find((c) => c.isExpected) ?? cfg.predictionChoices[0]!;
      const choices = cfg.predictionChoices.map((c) => ({
        id: c.id,
        label: [{ t: "text" as const, v: c.text }],
      }));
      const answerSpec: AnswerSpec = {
        kind: "choice",
        value: expectedChoice.id,
        options: choices,
      };
      const itemId = generateDomainId("itemInstance");
      const createdItem = await findOrCreateItemInstance(db, {
        id: itemId,
        templateId: `tpl_lesson_predict_${conceptId}`,
        templateVersion: 1,
        seed: 1,
        conceptId,
        prompt: [{ t: "text", v: cfg.prompt }],
        answer: serializeForDb(answerSpec),
        misconceptionAnswers: {},
        hints: [[{ t: "text", v: cfg.observationReveal.explanation }]],
        workedExample: {
          steps: [[{ t: "text", v: cfg.observationReveal.explanation }]],
          result: [{ t: "text", v: "Observe the cause and effect closely." }],
        },
        visual: null,
      });
      return {
        itemInstanceId: createdItem.id,
        step: {
          kind: "item",
          stepSeq,
          context,
          item: {
            id: createdItem.id,
            conceptId,
            prompt: createdItem.prompt as RichTextDto,
            input: { kind: "choice", choices },
          },
          help: ["hint", "explain", "worked_example"],
        },
      };
    }
  }

  // Fallback 3: DB concept (generated open-topic course or draft-enabled dynamic curriculum item)
  const conceptDb = await getConceptDbRecord(db, conceptId);
  if (!conceptDb) {
    throw new EngineError(`Unknown concept ${conceptId}`, 404, "CONCEPT_NOT_FOUND");
  }
  if (conceptDb.courseKind !== "generated" && !areDraftsServable()) {
    throw new EngineError("Practice for this topic is not available yet.", 404);
  }

  const matchedSubjectTopic = CURRICULUM_TOPICS.find((t) => t.conceptId === conceptId);
  const dyn = await generateDynamicItem(
    {
      topic: conceptDb.courseTitle,
      level: 6,
      subject: matchedSubjectTopic?.subject ?? "science",
      learningGoalId: conceptDb.id,
      learningGoal: conceptDb.description || conceptDb.studentTitle,
      difficulty: targetDiff ?? 2,
      preferredActivityType: "independent_check",
    },
    { studentId, db },
  );

  let rawChoices: Array<{ id: string; text: string }> = [];
  let correctChoiceId = "c1";
  if (dyn.answerSpec.kind === "choice") {
    rawChoices = dyn.answerSpec.choices.map((c) => ({ id: c.id, text: c.text }));
    correctChoiceId = dyn.answerSpec.correctChoiceId;
  } else if (dyn.config.type === "independent_check" && dyn.config.choices) {
    rawChoices = dyn.config.choices.map((c) => ({ id: c.id, text: c.text }));
    correctChoiceId = dyn.config.correctAnswer || rawChoices[0]?.id || "c1";
  } else {
    rawChoices = [
      { id: "c1", text: `${conceptDb.studentTitle}: ${conceptDb.description}` },
      { id: "c2", text: `It happens without any predictable rule or pattern.` },
      { id: "c3", text: `None of the steps connect to ${conceptDb.courseTitle}.` },
    ];
    correctChoiceId = "c1";
  }

  const seed = (stepSeq % 1000) + 1;
  const answerSpec: AnswerSpec = {
    kind: "choice",
    value: correctChoiceId,
    options: rawChoices.map((c) => ({
      id: c.id,
      label: [{ t: "text" as const, v: c.text }],
    })),
  };
  const itemId = generateDomainId("itemInstance");
  const createdItem = await findOrCreateItemInstance(db, {
    id: itemId,
    templateId: `dyn_${conceptId}`,
    templateVersion: 1,
    seed,
    conceptId,
    prompt: [{ t: "text", v: dyn.prompt }],
    answer: serializeForDb(answerSpec),
    misconceptionAnswers: {},
    hints: dyn.hintRungs.map((h) => [{ t: "text", v: h }]),
    workedExample: {
      steps: dyn.workedExample.steps.map((s) => [{ t: "text", v: s }]),
      result: [{ t: "text", v: dyn.workedExample.conclusion }],
    },
    visual: null,
  });

  return {
    itemInstanceId: createdItem.id,
    step: {
      kind: "item",
      stepSeq,
      context,
      item: {
        id: createdItem.id,
        conceptId,
        prompt: createdItem.prompt as RichTextDto,
        input: {
          kind: "choice",
          choices: rawChoices.map((c) => ({
            id: c.id,
            label: [{ t: "text" as const, v: c.text }],
          })),
        },
      },
      help: ["hint", "explain", "worked_example"],
    },
  };
}

/** Returns eligible unit bosses for a specific student world. Units without >= 8 T1 items return no boss at all. */
export async function getWorldBosses(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<UnitBossInfoDto[]> {
  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }

  const studentRepo = createStudentRepo(studentId, db);
  const [graph, beliefRows, scopedBattles, allBattles] = await Promise.all([
    loadCourseGraph(worldRow.course.id, db),
    studentRepo.getConceptBeliefs(),
    studentRepo.listBossBattles(worldId),
    studentRepo.listBossBattles(),
  ]);

  const battles = scopedBattles.length > 0 ? scopedBattles : allBattles;
  return computeWorldBossInfos(worldId, graph, beliefRows, battles);
}

class WorldNotFoundEngineError extends EngineError {
  constructor() {
    super("World not found", 404, "WORLD_NOT_FOUND");
  }
}

/** Starts a boss battle inside a specific world and eligible unit. */
export async function startUnitBossBattle(
  studentId: string,
  unitId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }
  if (worldRow.world.status === "archived") {
    throw new EngineError("World is archived", 409, "WORLD_ARCHIVED");
  }

  const bosses = await getWorldBosses(studentId, worldId, db);
  const boss = bosses.find((b) => b.unitId === unitId);
  if (!boss) {
    throw new EngineError(`No boss battle available for unit ${unitId}`, 404, "BOSS_NOT_FOUND");
  }
  if (!boss.unlocked) {
    throw new EngineError(`Boss battle is locked: ${boss.unlockRule}`, 409, "BOSS_LOCKED");
  }

  const graph = await loadCourseGraph(worldRow.course.id, db);
  const unitConcepts = graph.ownConcepts.filter((c) => c.unitId === unitId);
  const eligibleConcepts = unitConcepts
    .filter((c) => hasEnoughT1BossItems([c.id], 1))
    .map((c) => c.id);

  if (eligibleConcepts.length === 0 || !hasEnoughT1BossItems(eligibleConcepts, 8)) {
    throw new EngineError(
      `Unit ${unitId} does not have enough T1 exact or keyed items for a boss battle`,
      404,
      "NO_T1_BOSS_ITEMS",
    );
  }

  const studentRepo = createStudentRepo(studentId, db);
  await studentRepo.abandonActiveSessions();
  await markWorldOpened(studentId, worldId, db);

  const firstConcept = eligibleConcepts[0]!;
  const persona = resolveUnitBossPersona(unitId, boss.unitTitle);

  const { itemInstanceId, step } = await createStepFromItem(
    db,
    firstConcept,
    1,
    undefined,
    "boss",
    2,
    studentId,
  );

  const sessionId = generateDomainId("session");
  const bossId = generateDomainId("boss");

  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId,
    mode: "boss",
    focusConceptId: firstConcept,
    status: "active",
    budgetS: 1200,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      bossId,
      worldId,
      unitId,
      unitTitle: boss.unitTitle,
      bossName: persona.name,
      conceptIds: eligibleConcepts,
      totalN: 0,
      correctN: 0,
      missedConceptIds: [],
      itemAssistance: {},
    },
  });

  await studentRepo.createBossBattle({
    id: bossId,
    unitId,
    worldId,
    sessionId,
    itemIds: [itemInstanceId],
    correctN: 0,
    status: "active",
  });

  return {
    session: {
      id: createdSession.id,
      studentId: createdSession.studentId,
      worldId: createdSession.worldId,
      mode: "boss",
      focusConceptId: firstConcept,
      status: "active",
      budgetS: createdSession.budgetS,
      stepSeq: createdSession.stepSeq,
      startedAt: createdSession.startedAt.toISOString(),
    },
    initialStep: step,
  };
}

/**
 * Deterministic multi-world Daily Quest for today (Asia/Kolkata):
 * built on first request of the day across active ready worlds and kept for the day.
 * Returns null if the student has zero active ready worlds.
 */
export async function getDailyQuest(
  studentId: string,
  db: DbClient = getDb(),
): Promise<QuestDto | null> {
  const studentRepo = createStudentRepo(studentId, db);
  const today = toIstDateString(new Date().toISOString());

  const existingQuest = await studentRepo.getQuest(today);
  if (existingQuest) {
    return {
      id: existingQuest.id,
      questDate: existingQuest.questDate,
      status: existingQuest.status as QuestDto["status"],
      slots: existingQuest.slots as QuestSlot[],
      completedAt: existingQuest.completedAt?.toISOString() ?? null,
    };
  }

  const allWorlds = await listStudentWorlds(db, studentId, { status: "active" });
  const activeReadyWorlds = allWorlds.filter((w) => w.course.status === "ready");
  if (activeReadyWorlds.length === 0) {
    return null;
  }

  const [beliefRows, dueReviews, studentLevel] = await Promise.all([
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(),
    deriveStudentLevel(db, studentId),
  ]);

  const beliefMap = dbBeliefsToDomainMap(beliefRows);
  const graphs = await Promise.all(
    activeReadyWorlds.map(
      async (w) => [w.world.id, await loadCourseGraph(w.course.id, db)] as const,
    ),
  );
  const graphByWorld = new Map<string, LoadedCourseGraph>(graphs);
  const conceptTitles = new Map<string, string>();
  const worldMetaById = new Map(activeReadyWorlds.map((w) => [w.world.id, w]));

  const worldInputs = activeReadyWorlds
    .map((w) => {
      const graph = graphByWorld.get(w.world.id)!;
      if (graph.ownConcepts.length === 0) return null;
      for (const c of graph.ownConcepts) {
        conceptTitles.set(c.id, c.studentTitle);
      }

      return {
        worldId: w.world.id,
        courseId: w.course.id,
        status: w.world.status as "active",
        level: studentLevel,
        startConceptId: w.world.startConceptId,
        lastOpenedAtMs: w.world.lastOpenedAt ? w.world.lastOpenedAt.getTime() : null,
        createdAtMs: w.world.createdAt.getTime(),
        concepts: toDomainConcepts(graph),
      };
    })
    .filter((w): w is NonNullable<typeof w> => w !== null);

  if (worldInputs.length === 0) {
    return null;
  }

  const composed = composeMultiWorldDailyQuest({
    studentId,
    istDate: today,
    worlds: worldInputs,
    beliefs: beliefMap,
    dueReviews: dueReviews.map((r) => ({
      conceptId: r.conceptId,
      dueAt: r.dueAt.toISOString(),
    })),
  });

  if (!composed || composed.slots.length === 0) {
    return null;
  }

  const questSlots: QuestSlot[] = composed.slots.map((s) => {
    const wMeta = worldMetaById.get(s.worldId);
    const cTitle = conceptTitles.get(s.conceptId) ?? s.conceptId;
    const prefix = s.kind === "review" ? "Review" : s.kind === "stretch" ? "Stretch" : "Focus";
    return {
      slotId: `slot_${s.slotIndex + 1}_${s.kind}`,
      worldId: s.worldId,
      worldTitle: wMeta?.course.studentTitle ?? null,
      worldIcon: wMeta?.course.icon ?? null,
      worldColour: wMeta?.category.colour ?? null,
      title: `${prefix}: ${cTitle}`,
      kind: s.kind,
      conceptId: s.conceptId,
      completed: false,
    };
  });

  const questId = generateDomainId("quest");
  const [inserted] = await db
    .insert(quests)
    .values({
      id: questId,
      studentId,
      questDate: today,
      status: "in_progress",
      slots: questSlots as unknown as Record<string, unknown>[],
    })
    .onConflictDoNothing({ target: [quests.studentId, quests.questDate] })
    .returning();

  const stored = inserted ?? (await studentRepo.getQuest(today));
  if (!stored) {
    throw new EngineError("Failed to create daily quest", 500, "QUEST_CREATE_FAILED");
  }

  return {
    id: stored.id,
    questDate: stored.questDate,
    status: stored.status as QuestDto["status"],
    slots: stored.slots as QuestSlot[],
    completedAt: stored.completedAt?.toISOString() ?? null,
  };
}

export async function startDailyQuestSession(
  studentId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  const studentRepo = createStudentRepo(studentId, db);
  const quest = await getDailyQuest(studentId, db);

  if (!quest || quest.slots.length === 0) {
    throw new EngineError("Add a world to get your daily quest.", 400, "NO_ACTIVE_WORLDS");
  }

  // Resume active quest session if today's quest is already in progress.
  const activeSession = await studentRepo.getActiveSession();
  const counters = (activeSession?.counters as Record<string, unknown> | null) ?? {};
  if (
    activeSession &&
    activeSession.mode === "quest" &&
    activeSession.status === "active" &&
    activeSession.currentStep &&
    counters.questId === quest.id
  ) {
    return {
      session: {
        id: activeSession.id,
        studentId: activeSession.studentId,
        worldId: activeSession.worldId ?? null,
        mode: "quest",
        focusConceptId: (activeSession.focusConceptId as ConceptId) ?? null,
        status: "active",
        budgetS: activeSession.budgetS,
        stepSeq: activeSession.stepSeq,
        startedAt: activeSession.startedAt.toISOString(),
      },
      initialStep: activeSession.currentStep as StepDto,
    };
  }

  if (quest.status === "completed") {
    const firstSlot = quest.slots[0]!;
    return {
      session: {
        id: generateDomainId("session"),
        studentId,
        worldId: firstSlot.worldId ?? null,
        mode: "quest",
        focusConceptId: firstSlot.conceptId ?? null,
        status: "completed",
        budgetS: 600,
        stepSeq: quest.slots.length,
        startedAt: new Date().toISOString(),
      },
      initialStep: {
        kind: "summary",
        stepSeq: quest.slots.length,
        summary: {
          itemsAttempted: quest.slots.length,
          sparksEarned: 0,
          conceptsUpdated: quest.slots
            .map((s) => s.conceptId)
            .filter((c): c is ConceptId => Boolean(c)),
          comebackUnlocked: false,
          note: "You already completed today's Daily Quest!",
        },
      },
    };
  }

  await studentRepo.abandonActiveSessions();
  const firstSlot = quest.slots.find((s) => !s.completed) ?? quest.slots[0]!;
  if (!firstSlot.conceptId) {
    throw new EngineError("Quest slot is missing conceptId", 500, "QUEST_INVALID_SLOT");
  }

  const { step } = await createStepFromItem(
    db,
    firstSlot.conceptId,
    1,
    undefined,
    "quest",
    undefined,
    studentId,
  );

  const sessionId = generateDomainId("session");
  const slotIndex = quest.slots.findIndex((s) => s.slotId === firstSlot.slotId);

  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId: firstSlot.worldId ?? null,
    mode: "quest",
    focusConceptId: firstSlot.conceptId,
    status: "active",
    budgetS: 600,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      questId: quest.id,
      slotIndex: Math.max(slotIndex, 0),
      slots: quest.slots,
      completedSteps: 0,
      correctN: 0,
      itemAssistance: {},
    },
  });

  await studentRepo.updateQuest(quest.id, { sessionId });

  return {
    session: {
      id: createdSession.id,
      studentId: createdSession.studentId,
      worldId: createdSession.worldId,
      mode: "quest",
      focusConceptId: firstSlot.conceptId,
      status: "active",
      budgetS: createdSession.budgetS,
      stepSeq: createdSession.stepSeq,
      startedAt: createdSession.startedAt.toISOString(),
    },
    initialStep: step,
  };
}

/** Runs Quick Check independently per world using that world's course concept graph. */
export async function startWorldQuickCheck(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }
  if (worldRow.world.status === "archived") {
    throw new EngineError("World is archived", 409, "WORLD_ARCHIVED");
  }
  if (worldRow.course.status !== "ready") {
    throw new EngineError("World is not ready yet", 409, "COURSE_NOT_READY");
  }

  const graph = await loadCourseGraph(worldRow.course.id, db);
  if (graph.ownConcepts.length === 0) {
    throw new EngineError("Course has no concepts yet", 400, "EMPTY_COURSE");
  }

  const studentRepo = createStudentRepo(studentId, db);
  await studentRepo.abandonActiveSessions();
  await markWorldOpened(studentId, worldId, db);

  const studentLevel = await deriveStudentLevel(db, studentId);
  const domainConcepts = toDomainConcepts(graph);
  const qc = createQuickCheck(studentLevel, domainConcepts);
  const startConceptId = qc.currentConceptId ?? graph.ownConcepts[0]!.id;

  const { step } = await createStepFromItem(
    db,
    startConceptId,
    1,
    undefined,
    "quick_check",
    2,
    studentId,
  );

  const sessionId = generateDomainId("session");
  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId,
    mode: "quick_check",
    focusConceptId: startConceptId,
    status: "active",
    budgetS: 600,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      worldId,
      courseId: worldRow.course.id,
      quickCheckState: qc,
      completedSteps: 0,
      correctN: 0,
      itemAssistance: {},
    },
  });

  return {
    session: {
      id: createdSession.id,
      studentId: createdSession.studentId,
      worldId: createdSession.worldId,
      mode: "quick_check",
      focusConceptId: startConceptId,
      status: "active",
      budgetS: createdSession.budgetS,
      stepSeq: createdSession.stepSeq,
      startedAt: createdSession.startedAt.toISOString(),
    },
    initialStep: step,
  };
}

export async function initSolveWithMe(
  studentId: string,
  req: SolveInitRequest,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<SolveInitResponse> {
  // 1. Environment-level feature flag
  const envFlag = env.FEATURE_SOLVE_WITH_ME?.trim().toLowerCase();
  if (envFlag === "false" || envFlag === "0") {
    throw new EngineError("Solve With Me is currently disabled.", 403, "FEATURE_DISABLED");
  }

  // 2. Global database feature flag
  const [globalFlag] = await db
    .select()
    .from(featureFlags)
    .where(eq(featureFlags.key, "solve_enabled_global"))
    .limit(1);
  if (globalFlag) {
    const val = globalFlag.value as { enabled?: unknown } | boolean | null;
    if (val === false || (typeof val === "object" && val !== null && val.enabled === false)) {
      throw new EngineError("Solve With Me is currently disabled.", 403, "FEATURE_DISABLED");
    }
  }

  // 3. Class-level flag
  const [studentRow] = await db
    .select({ role: users.role, cohortId: users.cohortId })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  if (!studentRow || studentRow.role !== "student" || !studentRow.cohortId) {
    throw new EngineError(
      "Solve With Me is not enabled for your class.",
      403,
      "CLASS_SOLVE_DISABLED",
    );
  }
  const [cohortRow] = await db
    .select({ solveEnabled: cohorts.solveEnabled })
    .from(cohorts)
    .where(eq(cohorts.id, studentRow.cohortId))
    .limit(1);
  if (!cohortRow || !cohortRow.solveEnabled) {
    throw new EngineError(
      "Solve With Me is not enabled for your class.",
      403,
      "CLASS_SOLVE_DISABLED",
    );
  }

  const allConcepts = await db
    .select()
    .from(conceptsTable)
    .orderBy(asc(conceptsTable.topoOrder), asc(conceptsTable.id));
  if (allConcepts.length === 0) {
    throw new EngineError("No concepts configured yet", 500, "NO_CONCEPTS");
  }

  let chosenConcept =
    (req.conceptId ? allConcepts.find((c) => c.id === req.conceptId) : undefined) ?? undefined;

  if (!chosenConcept && req.text) {
    const matchedCuratedId = matchCuratedConceptByProblemText(req.text);
    if (matchedCuratedId) {
      chosenConcept = allConcepts.find((c) => c.id === matchedCuratedId);
    }
  }

  if (!chosenConcept && req.text) {
    const tokens = req.text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    let bestScore = 0;
    for (const c of allConcepts) {
      const hay = `${c.title} ${c.studentTitle} ${c.description}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score++;
      }
      if (score > bestScore) {
        bestScore = score;
        chosenConcept = c;
      }
    }
  }

  if (!chosenConcept) {
    const studentWorlds = await listStudentWorlds(db, studentId);
    const focusId = studentWorlds.find((w) => w.world.focusConceptId)?.world.focusConceptId;
    chosenConcept =
      (focusId ? allConcepts.find((c) => c.id === focusId) : undefined) ?? allConcepts[0]!;
  }

  const expObj = EXPLANATIONS[chosenConcept.id] ?? buildGenericExplanation(chosenConcept);

  const threadId = `slv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const initialStep: StepDto = {
    kind: "explanation",
    stepSeq: 1,
    route: "picture",
    body: [...expObj.picture] as RichTextDto,
    visual: undefined,
    source: "authored",
    then: "continue",
  };

  return {
    threadId,
    conceptId: chosenConcept.id,
    conceptTitle: chosenConcept.studentTitle,
    restated: req.text
      ? `Let's work through: "${req.text}"`
      : `Let's understand: ${chosenConcept.studentTitle}`,
    problemType: req.problemType ?? "arithmetic",
    initialStep,
  };
}

export async function startLearningSession(
  studentId: string,
  options: StartSessionRequest,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  if (options.mode === "quest") {
    return startDailyQuestSession(studentId, db);
  }
  if (options.mode === "quick_check") {
    if (!options.worldId) {
      throw new EngineError("worldId is required for quick_check", 400, "WORLD_ID_REQUIRED");
    }
    return startWorldQuickCheck(studentId, options.worldId, db);
  }
  if (options.mode === "boss") {
    if (!options.worldId) {
      throw new EngineError("worldId is required for boss battles", 400, "WORLD_ID_REQUIRED");
    }
    const worldRow = await getStudentWorld(db, studentId, options.worldId);
    if (!worldRow) throw new WorldNotFoundEngineError();
    const graph = await loadCourseGraph(worldRow.course.id, db);
    const requestedConcept = options.conceptId ?? options.focusConceptId;
    const matchedConcept = requestedConcept
      ? graph.ownConcepts.find((c) => c.id === requestedConcept)
      : undefined;
    const bosses = await getWorldBosses(studentId, options.worldId, db);
    const unitId =
      matchedConcept?.unitId ?? bosses.find((b) => b.unlocked)?.unitId ?? bosses[0]?.unitId;
    if (!unitId) {
      throw new EngineError("No eligible boss unit in this world", 404, "BOSS_NOT_FOUND");
    }
    return startUnitBossBattle(studentId, unitId, options.worldId, db);
  }

  const studentRepo = createStudentRepo(studentId, db);
  await studentRepo.abandonActiveSessions();

  if (options.mode === "diagnostic") {
    const studentWorlds = await listStudentWorlds(db, studentId);
    const targetWorld =
      (options.worldId ? await getStudentWorld(db, studentId, options.worldId) : undefined) ??
      studentWorlds.find((w) => w.world.status === "active" && w.course.status === "ready");
    if (!targetWorld) {
      throw new EngineError(
        "Add a world first to run a diagnostic check.",
        400,
        "NO_ACTIVE_WORLDS",
      );
    }

    const [graph, existingBeliefsList, studentLevel] = await Promise.all([
      loadCourseGraph(targetWorld.course.id, db),
      studentRepo.getConceptBeliefs(),
      deriveStudentLevel(db, studentId),
    ]);
    const domainConcepts = toDomainConcepts(graph);
    const existingBeliefs: Partial<Record<ConceptId, Belief["status"]>> = {};
    for (const b of existingBeliefsList) {
      existingBeliefs[b.conceptId] = b.status as Belief["status"];
    }

    const diag = createDiagnostic({
      level: studentLevel,
      existingBeliefs,
      concepts: domainConcepts,
    });
    const focusConceptId = diag.currentConceptId ?? graph.ownConcepts[0]?.id;
    if (!focusConceptId) {
      throw new EngineError("World course has no concepts yet", 400, "EMPTY_COURSE");
    }

    await markWorldOpened(studentId, targetWorld.world.id, db);
    const { step } = await createStepFromItem(
      db,
      focusConceptId,
      1,
      undefined,
      "diagnostic",
      undefined,
      studentId,
    );
    const sessionId = generateDomainId("session");
    const createdSession = await studentRepo.createSession({
      id: sessionId,
      worldId: targetWorld.world.id,
      mode: "diagnostic",
      focusConceptId,
      status: "active",
      budgetS: options.budgetS ?? 900,
      stepSeq: 1,
      currentStep: serializeForDb(step) as Record<string, unknown>,
      counters: {
        worldId: targetWorld.world.id,
        courseId: targetWorld.course.id,
        diagnosticState: diag,
        completedSteps: 0,
        correctN: 0,
      },
    });

    return {
      session: {
        id: createdSession.id,
        studentId: createdSession.studentId,
        worldId: createdSession.worldId,
        mode: "diagnostic",
        focusConceptId,
        status: "active",
        budgetS: createdSession.budgetS,
        stepSeq: createdSession.stepSeq,
        startedAt: createdSession.startedAt.toISOString(),
      },
      initialStep: step,
    };
  }

  // learn / review / solve_followup require a valid worldId owned by the student
  if ((options.mode === "learn" || options.mode === "review") && !options.worldId) {
    throw new EngineError(
      `worldId is required for ${options.mode} sessions`,
      400,
      "WORLD_ID_REQUIRED",
    );
  }

  const worldId = options.worldId;
  if (!worldId) {
    throw new EngineError("worldId is required", 400, "WORLD_ID_REQUIRED");
  }

  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }
  if (worldRow.world.status === "archived") {
    throw new EngineError("World is archived", 409, "WORLD_ARCHIVED");
  }
  if (worldRow.course.status !== "ready") {
    throw new EngineError(
      worldRow.course.status === "preparing"
        ? "This world is still getting ready. Check back in a moment."
        : "This world is currently unavailable.",
      409,
      "COURSE_NOT_READY",
    );
  }

  const [graph, beliefRows, studentLevel] = await Promise.all([
    loadCourseGraph(worldRow.course.id, db),
    studentRepo.getConceptBeliefs(),
    deriveStudentLevel(db, studentId),
  ]);

  if (graph.ownConcepts.length === 0) {
    throw new EngineError("This world has no concepts yet", 400, "EMPTY_COURSE");
  }

  const requestedConceptId = options.conceptId ?? options.focusConceptId;
  let focusConceptId: ConceptId;

  if (requestedConceptId) {
    if (!graph.conceptIds.has(requestedConceptId)) {
      throw new EngineError(
        `Concept ${requestedConceptId} does not belong to this world`,
        400,
        "CONCEPT_NOT_IN_WORLD",
      );
    }
    focusConceptId = requestedConceptId;
  } else {
    const domainConcepts = toDomainConcepts(graph);
    const beliefMap = dbBeliefsToDomainMap(beliefRows);
    const computed = focusConcept(
      { level: studentLevel, startConceptId: worldRow.world.startConceptId },
      beliefMap,
      domainConcepts,
    );
    focusConceptId = computed === "COURSE_COMPLETE" ? graph.ownConcepts[0]!.id : computed;
  }

  await markWorldOpened(studentId, worldId, db);

  const context = options.mode === "review" ? "review" : "learn";
  const { step } = await createStepFromItem(
    db,
    focusConceptId,
    1,
    undefined,
    context,
    undefined,
    studentId,
  );

  const sessionId = generateDomainId("session");
  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId,
    mode: options.mode,
    focusConceptId,
    status: "active",
    budgetS: options.budgetS,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      worldId,
      courseId: worldRow.course.id,
      completedSteps: 0,
      correctN: 0,
      consecutiveIndependentCorrect: 0,
      consecutiveIncorrect: 0,
      remediationCount: 0,
      recentTemplateIds: [],
      prereqRouteTaken: false,
    },
  });

  const sessionDto: LearningSessionDto = {
    id: createdSession.id,
    studentId: createdSession.studentId,
    worldId: createdSession.worldId,
    mode: createdSession.mode as LearningSessionDto["mode"],
    focusConceptId: (createdSession.focusConceptId as ConceptId) ?? null,
    status: "active",
    budgetS: createdSession.budgetS,
    stepSeq: createdSession.stepSeq,
    startedAt: createdSession.startedAt.toISOString(),
  };

  return {
    session: sessionDto,
    initialStep: step,
  };
}

export async function processSessionAttempt(
  studentId: string,
  sessionId: string,
  payload: SubmitAttemptRequest,
  rootDb: DbClient = getDb(),
): Promise<SubmitAttemptResponse> {
  return rootDb.transaction(async (tx) => {
    const db = tx as unknown as DbClient;
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('session'), hashtext(${sessionId}))`,
    );

    const studentRepo = createStudentRepo(studentId, db);
    const session = await studentRepo.getSession(sessionId);

    if (!session) {
      throw new EngineError("Learning session not found", 404, "SESSION_NOT_FOUND");
    }

    // 1. Idempotency check FIRST
    const existingAttempt = await db
      .select()
      .from(attempts)
      .where(
        and(
          eq(attempts.sessionId, sessionId),
          eq(attempts.clientAttemptId, payload.clientAttemptId),
        ),
      )
      .limit(1);

    if (existingAttempt[0]) {
      const cached = existingAttempt[0].response as Record<string, unknown> | null;
      if (cached && Object.keys(cached).length > 0) {
        return cached as unknown as SubmitAttemptResponse;
      }
      const sparksTotal = await studentRepo.getSparksTotal();
      const storedStep = (session.currentStep as StepDto | null) ?? null;
      const reconstructed: SubmitAttemptResponse = {
        attemptId: existingAttempt[0].id,
        outcome: existingAttempt[0].outcome as SubmitAttemptResponse["outcome"],
        misconceptionId: existingAttempt[0].misconceptionId as MisconceptionId | null,
        feedback: "This answer was already recorded.",
        tryAgain: false,
        teachingAction: "INDEPENDENT_PRACTICE",
        nextStep: session.status === "completed" ? null : storedStep,
        sparksAwarded: 0,
        totalSparks: sparksTotal,
        comebackCard: null,
        sessionCompleted: session.status === "completed",
      };
      await db
        .update(attempts)
        .set({ response: serializeForDb(reconstructed) as Record<string, unknown> })
        .where(eq(attempts.id, existingAttempt[0].id));
      return reconstructed;
    }

    if (session.status !== "active") {
      throw new EngineError("Learning session is no longer active", 400, "SESSION_INACTIVE");
    }

    // 2. Validate active item matches payload
    const currentStepObj = session.currentStep as { kind?: string; item?: ItemViewDto } | null;
    const currentStepItem = currentStepObj?.item;
    if (!currentStepItem?.id) {
      throw new EngineError("No active item in current step", 409, "NO_ACTIVE_ITEM");
    }
    if (payload.itemInstanceId !== currentStepItem.id) {
      throw new EngineError(
        "Submitted item does not match the current session item",
        409,
        "ITEM_MISMATCH",
      );
    }

    const item = await getItemInstance(db, payload.itemInstanceId);
    if (!item) {
      throw new EngineError("Item instance not found", 404, "ITEM_NOT_FOUND");
    }

    const conceptId = item.conceptId as ConceptId;
    const answerSpec = deserializeAnswerSpec(item.answer);
    const misconceptions = deserializeMisconceptions(item.misconceptionAnswers);

    const isDiagnostic = session.mode === "diagnostic";
    const isBoss = session.mode === "boss";
    const isQuickCheck = session.mode === "quick_check";
    const isQuest = session.mode === "quest";

    const priorStepAttempts = await db
      .select({ outcome: attempts.outcome })
      .from(attempts)
      .where(
        and(
          eq(attempts.sessionId, sessionId),
          eq(attempts.stepSeq, session.stepSeq),
          eq(attempts.itemInstanceId, item.id),
        ),
      );
    const priorSubstantiveIncorrect = priorStepAttempts.filter(
      (a) => a.outcome === "incorrect",
    ).length;
    const maxTries = isDiagnostic || isBoss || isQuickCheck ? 1 : 2;
    if (priorSubstantiveIncorrect >= maxTries) {
      throw new EngineError("This item has already been resolved", 409, "ITEM_ALREADY_RESOLVED");
    }
    const effectiveTryNo: 1 | 2 = priorSubstantiveIncorrect === 0 ? 1 : 2;

    // 4. Exact verification & content-injected heuristic misconception matching
    const verifyResult = verify(answerSpec, payload.rawAnswer, misconceptions);
    const outcome = verifyResult.outcome;

    const allStudentAttempts = await studentRepo.getAllAttempts();
    const conceptAttempts = allStudentAttempts.filter((a) => a.conceptId === conceptId);

    let candidateVal: MisconceptionValue = payload.rawAnswer;
    if (verifyResult.parsed) {
      const val = verifyResult.parsed.value;
      if (typeof val === "string") {
        candidateVal = val;
      } else if (val && typeof val === "object" && "n" in val && "d" in val) {
        candidateVal = val as MisconceptionValue;
      }
    }

    let correctVal: MisconceptionValue = rational(1n, 1n);
    if (answerSpec.kind === "order") {
      correctVal = answerSpec.value[0] ?? payload.rawAnswer;
    } else if (answerSpec.kind === "choice") {
      correctVal = answerSpec.value;
    } else {
      correctVal = answerSpec.value;
    }

    const detection =
      outcome === "incorrect"
        ? detectMisconception(
            conceptId,
            candidateVal,
            correctVal,
            misconceptions,
            conceptAttempts.map((a) => ({
              outcome: a.outcome as "correct" | "incorrect" | "unparseable" | "not_simplified",
              misconceptionId: a.misconceptionId
                ? (a.misconceptionId as MisconceptionId)
                : undefined,
            })),
            payload.rawAnswer,
            getConceptHeuristicMisconceptions,
          )
        : {
            primaryMisconceptionId: null,
            candidates: [],
            confidence: "unclassified" as const,
            evidenceCount: 0,
            isRecurring: false,
          };

    const misconceptionId =
      outcome === "incorrect"
        ? (detection.primaryMisconceptionId ?? verifyResult.misconceptionId ?? null)
        : null;

    const isFormatRetry = outcome === "unparseable" || outcome === "not_simplified";
    const isResolved =
      !isFormatRetry &&
      (isDiagnostic || isBoss || isQuickCheck || outcome === "correct" || effectiveTryNo >= 2);
    const tryAgain = !isResolved;

    const currentCounters = (session.counters as Record<string, unknown> | null) ?? {};
    const questSlotsForAttempt = (currentCounters.slots as QuestSlot[] | undefined) ?? [];
    const slotIndexForAttempt = (currentCounters.slotIndex as number | undefined) ?? 0;
    const attemptWorldId = isQuest
      ? (questSlotsForAttempt[slotIndexForAttempt]?.worldId ?? session.worldId ?? null)
      : (session.worldId ?? null);

    const itemAssistanceMap = (currentCounters.itemAssistance as Record<string, number>) ?? {};
    const serverItemAssistance = itemAssistanceMap[item.id] ?? 0;
    const effectiveAssistance = Math.max(serverItemAssistance, payload.assistanceLevel ?? 0) as
      0 | 1 | 2 | 3;

    const attemptId = generateDomainId("attempt");
    await studentRepo.recordAttempt({
      id: attemptId,
      sessionId,
      worldId: attemptWorldId,
      clientAttemptId: payload.clientAttemptId,
      stepSeq: session.stepSeq,
      itemInstanceId: item.id,
      conceptId,
      rawAnswer: payload.rawAnswer,
      parsed: (serializeForDb(verifyResult.parsed) as Record<string, unknown>) ?? null,
      outcome,
      misconceptionId,
      assistanceLevel: effectiveAssistance,
      tryNo: effectiveTryNo,
      isReview: session.mode === "review",
      mode: session.mode,
      verifierVersion: verifyResult.verifierVersion,
      latencyMs: payload.latencyMs,
    });

    // 5. Update Belief State (authoritative pure beliefReducer over stored evidence)
    let updatedBelief: ReturnType<typeof toPublicBelief> | undefined;
    let comebackCardDto: ComebackCardDto | null = null;
    let sparksAwarded = 0;
    let reconciledMisconceptions: readonly MisconceptionId[] = [];

    if (isResolved && !isDiagnostic && !isBoss) {
      const storedConceptAttempts = await db
        .select({
          attemptId: attempts.id,
          studentId: attempts.studentId,
          sessionId: attempts.sessionId,
          clientAttemptId: attempts.clientAttemptId,
          itemInstanceId: attempts.itemInstanceId,
          templateId: itemInstances.templateId,
          conceptId: attempts.conceptId,
          mode: attempts.mode,
          outcome: attempts.outcome,
          misconceptionId: attempts.misconceptionId,
          assistance: attempts.assistanceLevel,
          tryNo: attempts.tryNo,
          isReview: attempts.isReview,
          verifierVersion: attempts.verifierVersion,
          at: attempts.createdAt,
        })
        .from(attempts)
        .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
        .where(and(eq(attempts.studentId, studentId), eq(attempts.conceptId, conceptId)))
        .orderBy(asc(attempts.createdAt), asc(attempts.id));

      const updatedAttempts: CheckedAttempt[] = storedConceptAttempts.map((row) => ({
        attemptId: row.attemptId,
        studentId: row.studentId,
        sessionId: row.sessionId,
        clientAttemptId: row.clientAttemptId,
        itemInstanceId: row.itemInstanceId,
        templateId: row.templateId,
        conceptId: row.conceptId as ConceptId,
        mode: row.mode as CheckedAttempt["mode"],
        outcome: row.outcome as CheckedAttempt["outcome"],
        misconceptionId: row.misconceptionId ? (row.misconceptionId as MisconceptionId) : undefined,
        assistance: (row.assistance >= 0 && row.assistance <= 3 ? row.assistance : 0) as
          0 | 1 | 2 | 3,
        tryNo: (row.tryNo === 1 || row.tryNo === 2 ? row.tryNo : 1) as 1 | 2,
        isReview: row.isReview,
        verifierVersion: (row.verifierVersion as "verify-1.0") || "verify-1.0",
        at: row.at.toISOString(),
      }));

      const staticCount = TEMPLATES.filter((t) => t.conceptId === conceptId).length;
      const transitionHistory = replayTransitions(conceptId, updatedAttempts, {
        templatesForConcept: staticCount > 0 ? Math.min(3, staticCount) : 1,
      });
      const newState = transitionHistory.state;
      updatedBelief = toPublicBelief(newState);

      const existingBelief = await studentRepo.getConceptBelief(conceptId);
      reconciledMisconceptions = reconcileActiveMisconceptions(
        (existingBelief?.activeMisconceptionIds as MisconceptionId[]) ?? [],
        detection,
        outcome === "correct",
        effectiveAssistance === 0,
      );

      const eligibleIndependent = newState.history.filter((a) => a.assistance === 0);

      await studentRepo.upsertConceptBelief({
        studentId,
        conceptId,
        status: newState.status,
        estimate: newState.estimate ? String(newState.estimate) : null,
        reliability: newState.reliability,
        demonstratedAt: newState.demonstratedAt ? new Date(newState.demonstratedAt) : null,
        retainedAt: newState.retainedAt ? new Date(newState.retainedAt) : null,
        firstNeedsSupportAt: newState.firstNeedsSupportAt
          ? new Date(newState.firstNeedsSupportAt)
          : null,
        lastEvidenceAt: new Date(),
        activeMisconceptionIds: [...reconciledMisconceptions],
        independentN: eligibleIndependent.length,
        independentCorrectN: eligibleIndependent.filter((a) => a.outcome === "correct").length,
      });

      if (outcome === "correct" && effectiveTryNo === 1 && effectiveAssistance === 0) {
        const spk = await studentRepo.awardSparks(attemptId, "first_try_correct", 2);
        if (spk.awarded) sparksAwarded += 2;
      }

      if (
        newState.status === "demonstrated" &&
        existingBelief?.status !== "demonstrated" &&
        existingBelief?.status !== "retained"
      ) {
        const spk = await studentRepo.awardSparks(attemptId, "mastery_demonstrated", 20);
        if (spk.awarded) sparksAwarded += 20;

        const now = new Date();
        await studentRepo.scheduleReview({
          id: `rev_warmup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          conceptId,
          kind: "warmup",
          dueAt: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
        });
        await studentRepo.scheduleReview({
          id: `rev_retention_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          conceptId,
          kind: "retention",
          dueAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        });

        const conceptRow = await getConceptDbRecord(db, conceptId);
        const achievedAt =
          newState.demonstratedAt ?? newState.lastEvidenceAt ?? new Date().toISOString();
        const comebackData = buildComebackCard({
          conceptId,
          studentTitle: conceptRow?.studentTitle ?? conceptId,
          status: newState.status,
          firstNeedsSupportAt: newState.firstNeedsSupportAt,
          achievedAt,
          demonstratedAt: newState.demonstratedAt,
          history: updatedAttempts,
        });

        if (comebackData) {
          const cardMessage = renderComebackMessage(comebackData);
          const cardId = `cmk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const insertedCard = await studentRepo.createComebackCard({
            id: cardId,
            conceptId,
            transitionEventId: attemptId,
            pastAttemptIds: [...comebackData.pastAttemptIds],
            presentAttemptIds: [...comebackData.presentAttemptIds],
            message: {
              headline: "Your hard work paid off!",
              story: cardMessage,
              pastPrompt: `Initial practice on ${comebackData.pastDate}`,
              presentPrompt: `Demonstrated today!`,
            },
          });

          comebackCardDto = {
            id: insertedCard.id,
            conceptId,
            message: insertedCard.message as ComebackCardDto["message"],
            pastAttemptIds: insertedCard.pastAttemptIds,
            presentAttemptIds: insertedCard.presentAttemptIds,
            createdAt: insertedCard.createdAt.toISOString(),
          };
        }
      }
    }

    // 6. Teaching Action & Next Step
    let teachingAction: TeachingAction = "INDEPENDENT_PRACTICE";
    let nextStep: StepDto | null = null;
    let sessionCompleted = false;

    const completedSteps = isResolved
      ? ((currentCounters.completedSteps as number) ?? 0) + 1
      : ((currentCounters.completedSteps as number) ?? 0);
    const correctN =
      outcome === "correct"
        ? ((currentCounters.correctN as number) ?? 0) + 1
        : ((currentCounters.correctN as number) ?? 0);

    const consecutiveIndependentCorrect =
      outcome === "correct" && effectiveAssistance === 0
        ? ((currentCounters.consecutiveIndependentCorrect as number) ?? 0) + 1
        : outcome === "incorrect"
          ? 0
          : ((currentCounters.consecutiveIndependentCorrect as number) ?? 0);

    const consecutiveIncorrect =
      outcome === "incorrect"
        ? ((currentCounters.consecutiveIncorrect as number) ?? 0) + 1
        : outcome === "correct"
          ? 0
          : ((currentCounters.consecutiveIncorrect as number) ?? 0);

    let remediationCount = (currentCounters.remediationCount as number) ?? 0;
    const recentTemplateIds = [...((currentCounters.recentTemplateIds as string[]) ?? [])];
    if (item.templateId && !recentTemplateIds.includes(item.templateId)) {
      recentTemplateIds.push(item.templateId);
      if (recentTemplateIds.length > 3) recentTemplateIds.shift();
    }
    const prereqRouteTaken = (currentCounters.prereqRouteTaken as boolean) ?? false;

    let feedback = "Spot on! That's correct.";
    if (outcome === "not_simplified") {
      feedback = "Not yet! That answer is equivalent, but can be simplified further.";
    } else if (outcome === "unparseable") {
      feedback = "Not quite clear! Check your answer format and try again.";
    } else if (outcome === "incorrect") {
      if (tryAgain) {
        feedback = "Not yet! Take another look and give it another try.";
      } else if (misconceptionId && MISCONCEPTION_CATALOG[misconceptionId]) {
        feedback = `Not yet! Tip: ${MISCONCEPTION_CATALOG[misconceptionId].pattern}. Let's keep going.`;
      } else {
        feedback = "Not yet! Let's see how this one works and move forward.";
      }
    }

    const sessionWorldId = (currentCounters.worldId as string | undefined) ?? session.worldId;
    const loadSessionGraph = async (): Promise<{
      graph: LoadedCourseGraph | null;
      domainConcepts: readonly ConceptNode[];
    }> => {
      if (sessionWorldId) {
        const wRow = await getStudentWorld(db, studentId, sessionWorldId);
        if (wRow) {
          const g = await loadCourseGraph(wRow.course.id, db);
          return { graph: g, domainConcepts: toDomainConcepts(g) };
        }
      }
      if (typeof currentCounters.courseId === "string") {
        const g = await loadCourseGraph(currentCounters.courseId, db);
        return { graph: g, domainConcepts: toDomainConcepts(g) };
      }
      return { graph: null, domainConcepts: [] };
    };

    if (tryAgain) {
      teachingAction = isFormatRetry ? "ASK_CLARIFICATION" : "GIVE_HINT";
      nextStep = {
        kind: "feedback_then_retry",
        stepSeq: session.stepSeq,
        message: [{ t: "text", v: feedback }],
        item: currentStepItem,
      };
      await studentRepo.updateSession(sessionId, {
        currentStep: serializeForDb(nextStep) as Record<string, unknown>,
      });
    } else if (isDiagnostic) {
      const rawDiag = currentCounters.diagnosticState as DiagnosticState;
      const { graph, domainConcepts } = await loadSessionGraph();
      const nextDiagState = stepDiagnostic(
        rawDiag,
        {
          correct: outcome === "correct",
          misconceptionId: misconceptionId ?? undefined,
        },
        domainConcepts,
      );

      if (nextDiagState.done) {
        teachingAction = "ADVANCE";
        sessionCompleted = true;
        nextStep = null;

        const recStart =
          nextDiagState.recommendedStartConceptId ?? graph?.ownConcepts[0]?.id ?? null;
        if (sessionWorldId && recStart) {
          const { worlds } = await import("@gaps/db");
          await db
            .update(worlds)
            .set({
              focusConceptId: recStart,
              startConceptId: recStart,
              lastOpenedAt: new Date(),
            })
            .where(and(eq(worlds.id, sessionWorldId), eq(worlds.studentId, studentId)));
        }

        await studentRepo.updateSession(sessionId, {
          status: "completed",
          endedAt: new Date(),
          counters: {
            ...currentCounters,
            diagnosticState: nextDiagState,
            completedSteps,
            correctN,
          },
        });
      } else {
        const nextSeq = session.stepSeq + 1;
        const nextConcept =
          nextDiagState.currentConceptId ?? graph?.ownConcepts[0]?.id ?? conceptId;
        const { step } = await createStepFromItem(
          db,
          nextConcept,
          nextSeq,
          undefined,
          "diagnostic",
          undefined,
          studentId,
        );
        nextStep = step;
        teachingAction = outcome === "correct" ? "ADVANCE" : "REVIEW_PREREQUISITE";

        await studentRepo.updateSession(sessionId, {
          stepSeq: nextSeq,
          currentStep: serializeForDb(step) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            diagnosticState: nextDiagState,
            completedSteps,
            correctN,
          },
        });
      }
    } else if (isBoss) {
      teachingAction = outcome === "correct" ? "ADVANCE" : "GIVE_HINT";
      const bossId = currentCounters.bossId as string;
      const unitId = (currentCounters.unitId as string) || "";
      const bossName = (currentCounters.bossName as string) || "The Boss";
      const bossConceptIds = (currentCounters.conceptIds as string[] | undefined) ?? [conceptId];
      const correctCount =
        ((currentCounters.correctN as number) ?? 0) + (outcome === "correct" ? 1 : 0);
      const totalCount = ((currentCounters.totalN as number) ?? 0) + 1;
      const missedConceptIds = [...((currentCounters.missedConceptIds as string[]) ?? [])];
      if (outcome !== "correct") {
        missedConceptIds.push(item.conceptId);
      }

      if (totalCount >= 8) {
        sessionCompleted = true;
        const isDefeated = correctCount >= 6;
        const finishSpk = await studentRepo.awardSparks(bossId, "boss_finish", 10);
        if (finishSpk.awarded) sparksAwarded += 10;
        if (isDefeated) {
          const winSpk = await studentRepo.awardSparks(bossId, "boss_win", 40);
          if (winSpk.awarded) sparksAwarded += 40;
        }

        await studentRepo.updateBossBattle(bossId, {
          status: isDefeated ? "defeated" : "retreated",
          correctN: correctCount,
        });

        const uniqueMissed = Array.from(new Set(missedConceptIds));
        const dbConceptNames: string[] = [];
        for (const cid of uniqueMissed) {
          const row = await getConceptDbRecord(db, cid);
          dbConceptNames.push(row?.studentTitle ?? cid);
        }

        const note = isDefeated
          ? `Victory! You defeated ${bossName} with ${correctCount}/8 correct!`
          : `Good effort! You answered ${correctCount}/8 correctly. Practise ${dbConceptNames.join(", ")} before challenging again.`;

        nextStep = {
          kind: "summary",
          stepSeq: session.stepSeq + 1,
          summary: {
            itemsAttempted: 8,
            sparksEarned: sparksAwarded,
            conceptsUpdated: uniqueMissed.length > 0 ? uniqueMissed : [conceptId],
            comebackUnlocked: false,
            note,
          },
        };

        await studentRepo.updateSession(sessionId, {
          status: "completed",
          endedAt: new Date(),
          counters: {
            ...currentCounters,
            totalN: totalCount,
            correctN: correctCount,
            missedConceptIds,
          },
        });
      } else {
        const nextSeq = session.stepSeq + 1;
        const nextConcept = bossConceptIds[totalCount % bossConceptIds.length]!;
        const { itemInstanceId, step } = await createStepFromItem(
          db,
          nextConcept,
          nextSeq,
          undefined,
          "boss",
          2,
          studentId,
        );
        nextStep = step;

        const currentBoss = await studentRepo.getBossBattle(unitId, sessionWorldId ?? undefined);
        if (currentBoss) {
          await studentRepo.updateBossBattle(bossId, {
            itemIds: [...(currentBoss.itemIds ?? []), itemInstanceId],
          });
        }

        await studentRepo.updateSession(sessionId, {
          stepSeq: nextSeq,
          currentStep: serializeForDb(step) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            totalN: totalCount,
            correctN: correctCount,
            missedConceptIds,
          },
        });
      }
    } else if (isQuest) {
      teachingAction = outcome === "correct" ? "ADVANCE" : "GIVE_HINT";
      const questId = currentCounters.questId as string;
      const slotIndex = (currentCounters.slotIndex as number) ?? 0;
      const questSlots = [...((currentCounters.slots as QuestSlot[]) ?? [])];

      if (questSlots[slotIndex]) {
        questSlots[slotIndex] = { ...questSlots[slotIndex]!, completed: true };
        await studentRepo.updateQuest(questId, {
          slots: questSlots as unknown as Record<string, unknown>[],
        });
      }

      const nextSlotIndex = slotIndex + 1;
      if (nextSlotIndex >= questSlots.length) {
        sessionCompleted = true;
        await studentRepo.updateQuest(questId, {
          status: "completed",
          completedAt: new Date(),
        });

        const qSpk = await studentRepo.awardSparks(questId, "quest", 20);
        if (qSpk.awarded) sparksAwarded += 20;

        nextStep = {
          kind: "summary",
          stepSeq: session.stepSeq + 1,
          summary: {
            itemsAttempted: questSlots.length,
            sparksEarned: sparksAwarded,
            conceptsUpdated: Array.from(
              new Set(questSlots.map((s) => s.conceptId).filter((c): c is ConceptId => Boolean(c))),
            ),
            comebackUnlocked: false,
            note: "Brilliant! You completed today's Daily Quest and earned +20 Sparks!",
          },
        };

        await studentRepo.updateSession(sessionId, {
          status: "completed",
          endedAt: new Date(),
          counters: {
            ...currentCounters,
            slotIndex: nextSlotIndex,
            slots: questSlots,
          },
        });
      } else {
        const nextSeq = session.stepSeq + 1;
        const nextSlot = questSlots[nextSlotIndex]!;
        const nextConcept = nextSlot.conceptId ?? conceptId;
        const { step } = await createStepFromItem(
          db,
          nextConcept,
          nextSeq,
          undefined,
          "quest",
          undefined,
          studentId,
        );
        nextStep = step;

        await studentRepo.updateSession(sessionId, {
          worldId: nextSlot.worldId ?? session.worldId,
          focusConceptId: nextConcept,
          stepSeq: nextSeq,
          currentStep: serializeForDb(step) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            slotIndex: nextSlotIndex,
            slots: questSlots,
          },
        });
      }
    } else if (isQuickCheck) {
      teachingAction = outcome === "correct" ? "ADVANCE" : "REVIEW_PREREQUISITE";
      const { graph, domainConcepts } = await loadSessionGraph();
      const rawQcState = currentCounters.quickCheckState as QuickCheckState | undefined;
      const qcState: QuickCheckState = rawQcState ?? {
        level: "6",
        tested: [conceptId],
        lowestMiss: null,
        highestHit: null,
        currentConceptId: conceptId,
        done: false,
        startConceptId: null,
      };

      const nextQc = stepQuickCheck(qcState, outcome === "correct", domainConcepts);

      if (!nextQc.done && nextQc.currentConceptId) {
        const nextSeq = session.stepSeq + 1;
        const { step } = await createStepFromItem(
          db,
          nextQc.currentConceptId,
          nextSeq,
          undefined,
          "quick_check",
          2,
          studentId,
        );
        nextStep = step;

        await studentRepo.updateSession(sessionId, {
          stepSeq: nextSeq,
          focusConceptId: nextQc.currentConceptId,
          currentStep: serializeForDb(step) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            quickCheckState: nextQc,
            completedSteps,
            correctN,
          },
        });
      } else {
        sessionCompleted = true;
        const recStart = nextQc.startConceptId ?? graph?.ownConcepts[0]?.id ?? conceptId;
        const now = new Date();
        if (sessionWorldId) {
          const { worlds } = await import("@gaps/db");
          await db
            .update(worlds)
            .set({
              focusConceptId: recStart,
              startConceptId: recStart,
              quickCheckDoneAt: now,
              lastOpenedAt: now,
            })
            .where(and(eq(worlds.id, sessionWorldId), eq(worlds.studentId, studentId)));
        }

        const recMeta = await getConceptDbRecord(db, recStart);
        nextStep = {
          kind: "summary",
          stepSeq: session.stepSeq + 1,
          summary: {
            itemsAttempted: nextQc.tested.length,
            sparksEarned: sparksAwarded,
            conceptsUpdated: [recStart],
            comebackUnlocked: false,
            note: `Quick Check complete! We found your starting point: ${recMeta?.studentTitle ?? recStart}.`,
          },
        };

        await studentRepo.updateSession(sessionId, {
          status: "completed",
          endedAt: now,
          counters: {
            ...currentCounters,
            quickCheckState: nextQc,
            completedSteps,
            correctN,
          },
        });
      }
    } else {
      // Adaptive Question Selection inside this world (including bridge prerequisites for R7)
      const existingBeliefs = await studentRepo.getConceptBeliefs();
      const beliefMap = new Map(existingBeliefs.map((b) => [b.conceptId, b]));

      const prereqRows = await db
        .select({ prereqId: conceptEdges.prereqId })
        .from(conceptEdges)
        .where(eq(conceptEdges.conceptId, conceptId));

      const prerequisiteBeliefs: Belief[] = prereqRows.map((e) => {
        const b = beliefMap.get(e.prereqId);
        return {
          conceptId: e.prereqId,
          status: (b?.status as Belief["status"]) ?? "not_assessed",
          estimate: b?.estimate ? Number(b.estimate) : null,
          reliability: (b?.reliability as Belief["reliability"]) ?? "missing",
          demonstratedAt: b?.demonstratedAt ? b.demonstratedAt.toISOString() : null,
          retainedAt: b?.retainedAt ? b.retainedAt.toISOString() : null,
          firstNeedsSupportAt: b?.firstNeedsSupportAt ? b.firstNeedsSupportAt.toISOString() : null,
          activeMisconceptionIds: (b?.activeMisconceptionIds as MisconceptionId[]) ?? [],
          policyVersion: POLICY_VERSION,
          version: b?.version ?? 1,
        };
      });

      const currentBeliefObj: Belief = {
        conceptId,
        status:
          updatedBelief?.status ??
          (beliefMap.get(conceptId)?.status as Belief["status"]) ??
          "not_assessed",
        estimate: updatedBelief
          ? 0.5
          : beliefMap.get(conceptId)?.estimate
            ? Number(beliefMap.get(conceptId)!.estimate)
            : null,
        reliability:
          updatedBelief?.reliability ??
          (beliefMap.get(conceptId)?.reliability as Belief["reliability"]) ??
          "missing",
        demonstratedAt:
          updatedBelief?.demonstratedAt ??
          (beliefMap.get(conceptId)?.demonstratedAt
            ? beliefMap.get(conceptId)!.demonstratedAt!.toISOString()
            : null),
        retainedAt:
          updatedBelief?.retainedAt ??
          (beliefMap.get(conceptId)?.retainedAt
            ? beliefMap.get(conceptId)!.retainedAt!.toISOString()
            : null),
        firstNeedsSupportAt:
          updatedBelief?.firstNeedsSupportAt ??
          (beliefMap.get(conceptId)?.firstNeedsSupportAt
            ? beliefMap.get(conceptId)!.firstNeedsSupportAt!.toISOString()
            : null),
        activeMisconceptionIds: [...reconciledMisconceptions],
        policyVersion: POLICY_VERSION,
        version: 1,
      };

      const rng = createRng(Date.now() ^ 0xa5a5a5a5);
      const staticTpls = TEMPLATES.filter(
        (t) => t.conceptId === conceptId && isTemplateServable(t),
      );
      const candidateTemplates =
        staticTpls.length > 0
          ? staticTpls.map((t) => ({
              id: t.id,
              difficulty: t.difficulty,
              reviewed: t.review.status === "reviewed",
            }))
          : [{ id: item.templateId, difficulty: 2 as const, reviewed: false }];

      const adaptiveDecision = selectAdaptiveActivity(
        {
          focusConceptId: conceptId,
          belief: currentBeliefObj,
          prerequisiteBeliefs,
          recentAttempts: conceptAttempts.map((a) => ({
            conceptId: a.conceptId,
            outcome: a.outcome as "correct" | "incorrect" | "unparseable" | "not_simplified",
            assistance: a.assistanceLevel ?? 0,
            tryNo: a.tryNo ?? 1,
            misconceptionId: a.misconceptionId ?? undefined,
          })),
          consecutiveIndependentCorrect,
          consecutiveIncorrect,
          activeMisconceptions: reconciledMisconceptions,
          recentTemplateIds,
          remediationCount,
          sessionMode: session.mode as "learn" | "review",
          prereqRouteTaken,
        },
        candidateTemplates,
        rng,
      );

      if (adaptiveDecision.sessionCompleted || completedSteps >= 5) {
        teachingAction = "ADVANCE";
        sessionCompleted = true;
        nextStep = null;
        await studentRepo.updateSession(sessionId, {
          status: "completed",
          endedAt: new Date(),
          counters: {
            ...currentCounters,
            completedSteps,
            correctN,
            consecutiveIndependentCorrect,
            consecutiveIncorrect,
            remediationCount,
            recentTemplateIds,
            prereqRouteTaken,
          },
        });
      } else if (adaptiveDecision.action === "EXPLAIN") {
        teachingAction = "EXPLAIN";
        remediationCount += 1;
        const route = adaptiveDecision.explanationRoute ?? "picture";
        const authoredExp = EXPLANATIONS[conceptId];
        const conceptDb = authoredExp ? null : await getConceptDbRecord(db, conceptId);
        const exp =
          authoredExp ??
          buildGenericExplanation(
            conceptDb ?? { studentTitle: conceptId, description: "Review the key concept." },
          );
        const nextSeq = session.stepSeq + 1;
        nextStep = {
          kind: "explanation",
          stepSeq: nextSeq,
          route,
          body: [...exp[route]] as RichTextDto,
          visual: (item.visual as VisualSpecDto) ?? undefined,
          source: "authored",
          then: "continue",
        };

        await studentRepo.updateSession(sessionId, {
          stepSeq: nextSeq,
          currentStep: serializeForDb(nextStep) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            completedSteps,
            correctN,
            consecutiveIndependentCorrect,
            consecutiveIncorrect,
            remediationCount,
            recentTemplateIds,
            prereqRouteTaken,
          },
        });
      } else if (adaptiveDecision.action === "WORKED_EXAMPLE") {
        teachingAction = "WORKED_EXAMPLE";
        remediationCount += 1;
        const nextSeq = session.stepSeq + 1;
        const we = item.workedExample as { steps?: RichTextDto[]; result?: RichTextDto } | null;
        nextStep = {
          kind: "worked_example",
          stepSeq: nextSeq,
          steps: we?.steps ?? [],
          result: we?.result ?? [{ t: "text", v: "Complete the steps." }],
        };

        await studentRepo.updateSession(sessionId, {
          stepSeq: nextSeq,
          currentStep: serializeForDb(nextStep) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            completedSteps,
            correctN,
            consecutiveIndependentCorrect,
            consecutiveIncorrect,
            remediationCount,
            recentTemplateIds,
            prereqRouteTaken,
          },
        });
      } else if (adaptiveDecision.action === "REVIEW_PREREQUISITE") {
        teachingAction = "REVIEW_PREREQUISITE";
        const nextSeq = session.stepSeq + 1;
        const targetConceptId = adaptiveDecision.targetConceptId;
        const { step } = await createStepFromItem(
          db,
          targetConceptId,
          nextSeq,
          adaptiveDecision.preferredTemplateId,
          "learn",
          adaptiveDecision.targetDifficulty,
          studentId,
        );
        nextStep = step;

        await studentRepo.updateSession(sessionId, {
          stepSeq: nextSeq,
          currentStep: serializeForDb(step) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            completedSteps,
            correctN,
            consecutiveIndependentCorrect,
            consecutiveIncorrect,
            remediationCount,
            recentTemplateIds,
            prereqRouteTaken: true,
          },
        });
      } else {
        teachingAction = "INDEPENDENT_PRACTICE";
        const nextSeq = session.stepSeq + 1;
        const { step } = await createStepFromItem(
          db,
          conceptId,
          nextSeq,
          adaptiveDecision.preferredTemplateId,
          "learn",
          adaptiveDecision.targetDifficulty,
          studentId,
        );
        nextStep = step;

        await studentRepo.updateSession(sessionId, {
          stepSeq: nextSeq,
          currentStep: serializeForDb(step) as Record<string, unknown>,
          counters: {
            ...currentCounters,
            completedSteps,
            correctN,
            consecutiveIndependentCorrect,
            consecutiveIncorrect,
            remediationCount,
            recentTemplateIds,
            prereqRouteTaken,
          },
        });
      }
    }

    const sparksTotal = await studentRepo.getSparksTotal();

    const response: SubmitAttemptResponse = {
      attemptId,
      outcome,
      misconceptionId,
      feedback,
      tryAgain,
      teachingAction,
      nextStep,
      belief: updatedBelief
        ? {
            ...updatedBelief,
            activeMisconceptionIds: [...updatedBelief.activeMisconceptionIds],
          }
        : undefined,
      sparksAwarded,
      totalSparks: sparksTotal,
      comebackCard: comebackCardDto,
      sessionCompleted,
    };

    await db
      .update(attempts)
      .set({ response: serializeForDb(response) as Record<string, unknown> })
      .where(eq(attempts.id, attemptId));

    return response;
  });
}

export async function requestSessionHelp(
  studentId: string,
  sessionId: string,
  req: RequestHelpRequest,
  rootDb: DbClient = getDb(),
): Promise<RequestHelpResponse> {
  return rootDb.transaction(async (tx) => {
    const db = tx as unknown as DbClient;
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('session'), hashtext(${sessionId}))`,
    );

    const studentRepo = createStudentRepo(studentId, db);
    const session = await studentRepo.getSession(sessionId);

    if (!session || session.status !== "active") {
      throw new EngineError("Active session not found", 404);
    }

    const currentStep = session.currentStep as { item?: { id: string } } | null;
    if (!currentStep?.item?.id) {
      throw new EngineError("No active item in current step", 400);
    }

    const item = await getItemInstance(db, currentStep.item.id);
    if (!item) {
      throw new EngineError("Item not found", 404);
    }

    let computedAssistanceLevel = 1;
    let responsePayload: RequestHelpResponse;

    if (req.kind === "hint") {
      const hints = (item.hints as unknown[]) ?? [];
      const rungIndex = Math.min(Math.max((req.rung ?? 1) - 1, 0), Math.max(hints.length - 1, 0));
      const hintContent = hints[rungIndex] ?? [{ t: "text", v: "Read the prompt carefully." }];
      computedAssistanceLevel = Math.min(3, rungIndex + 1);
      responsePayload = {
        kind: "hint",
        content: hintContent,
        assistanceLevel: computedAssistanceLevel,
      };
    } else if (req.kind === "worked_example") {
      computedAssistanceLevel = 3;
      responsePayload = {
        kind: "worked_example",
        content: item.workedExample,
        assistanceLevel: 3,
      };
    } else if (req.kind === "explanation") {
      const conceptId = item.conceptId;
      const authored = EXPLANATIONS[conceptId];
      const dbConcept = authored ? null : await getConceptDbRecord(db, conceptId);
      const explanation =
        authored ??
        buildGenericExplanation(
          dbConcept ?? { studentTitle: conceptId, description: "Review the core idea." },
        );
      const route = req.route ?? "picture";
      const content = explanation[route];
      computedAssistanceLevel = 2;
      responsePayload = {
        kind: "explanation",
        content,
        assistanceLevel: 2,
      };
    } else {
      throw new EngineError("Unsupported help kind", 400);
    }

    const counters = (session.counters as Record<string, unknown>) ?? {};
    const itemAssistance = (counters.itemAssistance as Record<string, number>) ?? {};
    const currentAssistance = itemAssistance[item.id] ?? 0;
    const updatedItemAssistance = {
      ...itemAssistance,
      [item.id]: Math.max(currentAssistance, computedAssistanceLevel),
    };

    await db
      .update(learningSessions)
      .set({
        counters: serializeForDb({
          ...counters,
          itemAssistance: updatedItemAssistance,
        }) as Record<string, unknown>,
      })
      .where(and(eq(learningSessions.id, sessionId), eq(learningSessions.studentId, studentId)));

    return responsePayload;
  });
}

function buildWeekRhythm(attemptDates: readonly Date[], now: Date = new Date()) {
  const activeDates = new Set(attemptDates.map((d) => toIstDateString(d.toISOString())));
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
  const days: Array<{ date: string; label: string; active: boolean }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
    const istDate = toIstDateString(dt.toISOString());
    const [y, m, d] = istDate.split("-").map((n) => Number.parseInt(n, 10));
    const utcDay = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
    days.push({
      date: istDate,
      label: labels[utcDay] ?? "Day",
      active: activeDates.has(istDate),
    });
  }
  return days;
}

/** Worlds-first Home payload for students (continue card, mixed quest, active worlds, suggestions if < 3 active). */
export async function getWorldsHome(
  studentId: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<WorldsHomeResponse> {
  const studentRepo = createStudentRepo(studentId, db);
  const profile = await studentRepo.getProfile();
  if (!profile) {
    throw new EngineError("Student profile not found", 404);
  }

  const state = await studentRepo.ensureStudentState();
  const [
    worldRows,
    beliefRows,
    dueReviews,
    cards,
    activeSessionRow,
    dailyQuest,
    allAttempts,
    recentSparksRows,
    studentLevel,
    aiPermission,
    cohortRow,
  ] = await Promise.all([
    listStudentWorlds(db, studentId),
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(),
    studentRepo.getComebackCards(),
    studentRepo.getActiveSession(),
    getDailyQuest(studentId, db),
    studentRepo.getAllAttempts(),
    db.select().from(sparksLedger).where(eq(sparksLedger.studentId, studentId)),
    deriveStudentLevel(db, studentId),
    checkStudentAiPermission(studentId, db, env),
    profile.cohortId
      ? db
          .select({ name: cohorts.name })
          .from(cohorts)
          .where(eq(cohorts.id, profile.cohortId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const dueConceptSet = new Set(dueReviews.map((r) => r.conceptId));
  const graphs = await Promise.all(
    Array.from(new Set(worldRows.map((w) => w.course.id))).map(
      async (cid) => [cid, await loadCourseGraph(cid, db)] as const,
    ),
  );
  const graphByCourse = new Map(graphs);

  const worldSummaries = worldRows.map((row) =>
    buildWorldSummaryDto(
      row,
      graphByCourse.get(row.course.id)!,
      beliefRows,
      dueConceptSet,
      studentLevel,
    ),
  );

  const activeWorlds = worldSummaries.filter((w) => w.status === "active");
  const continueWorld =
    activeWorlds.find((w) => w.courseStatus === "ready") ?? activeWorlds[0] ?? null;

  const activeSessionCounters =
    (activeSessionRow?.counters as Record<string, unknown> | null) ?? {};
  const activeSessionLessonId =
    activeSessionRow?.mode === "lesson" && typeof activeSessionCounters.lessonId === "string"
      ? activeSessionCounters.lessonId
      : null;

  const activeSession = activeSessionRow
    ? {
        id: activeSessionRow.id,
        mode: activeSessionRow.mode,
        focusConceptId: activeSessionRow.focusConceptId ?? null,
        lessonId: activeSessionLessonId,
        stepSeq: activeSessionRow.stepSeq,
      }
    : null;

  const suggestions =
    activeWorlds.length < 3
      ? (await getCatalogSuggestions(studentId, studentLevel, db, env)).suggestions
      : undefined;

  const todayIst = toIstDateString(new Date().toISOString());
  const recentAwarded = recentSparksRows
    .filter((s) => toIstDateString(s.createdAt.toISOString()) === todayIst)
    .reduce((acc, s) => acc + s.amount, 0);

  return {
    student: {
      id: profile.id,
      displayName: profile.displayName,
      cohortName: cohortRow[0]?.name ?? null,
      sparksTotal: state.sparksTotal,
      onboardedAt: state.onboardedAt ? state.onboardedAt.toISOString() : null,
      learnerLevel: state.learnerLevel ?? null,
    },
    continue: continueWorld
      ? {
          worldId: continueWorld.id,
          worldTitle: continueWorld.title,
          worldIcon: continueWorld.icon,
          worldColour: continueWorld.colour,
          next: continueWorld.next,
          activeSession,
        }
      : null,
    quest: dailyQuest,
    worlds: worldSummaries,
    ...(suggestions !== undefined ? { suggestions } : {}),
    aiAllowed: aiPermission.allowed,
    comebackCards: cards.slice(0, 3).map((c) => ({
      id: c.id,
      conceptId: c.conceptId,
      message: c.message as ComebackCardDto["message"],
      pastAttemptIds: c.pastAttemptIds,
      presentAttemptIds: c.presentAttemptIds,
      seenAt: c.seenAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    })),
    sparks: {
      total: state.sparksTotal,
      recentAwarded,
    },
    weekRhythm: buildWeekRhythm(allAttempts.map((a) => a.createdAt)),
  };
}

export async function advanceLearningSessionStep(
  studentId: string,
  sessionId: string,
  rootDb: DbClient = getDb(),
): Promise<{ step: StepDto }> {
  return rootDb.transaction(async (tx) => {
    const db = tx as unknown as DbClient;
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('session'), hashtext(${sessionId}))`,
    );

    const studentRepo = createStudentRepo(studentId, db);
    const session = await studentRepo.getSession(sessionId);
    if (!session || session.status !== "active") {
      throw new EngineError("Active session not found", 404);
    }

    let conceptId = session.focusConceptId;
    if (!conceptId && session.worldId) {
      const worldRow = await getStudentWorld(db, studentId, session.worldId);
      if (worldRow) {
        const graph = await loadCourseGraph(worldRow.course.id, db);
        conceptId = graph.ownConcepts[0]?.id ?? null;
      }
    }
    if (!conceptId) {
      const firstCourses = await listCourses(db, { status: "ready" });
      if (firstCourses[0]) {
        const graph = await loadCourseGraph(firstCourses[0].id, db);
        conceptId = graph.ownConcepts[0]?.id ?? null;
      }
    }
    if (!conceptId) {
      throw new EngineError("No concept available to advance session", 400, "CONCEPT_NOT_FOUND");
    }

    const nextSeq = session.stepSeq + 1;
    const { step } = await createStepFromItem(
      db,
      conceptId,
      nextSeq,
      undefined,
      session.mode as "learn",
      undefined,
      studentId,
    );

    await studentRepo.updateSession(sessionId, {
      stepSeq: nextSeq,
      currentStep: serializeForDb(step) as Record<string, unknown>,
    });

    return { step };
  });
}
