import { pathToFileURL } from "node:url";
import { isLocalBrowserTestHarness, type SwitchEnv } from "@gaps/contracts/runtime-switches";
import {
  createRng,
  makeUlid,
  replayBeliefs,
  toIstDateString,
  toPublicBelief,
  type CheckedAttempt,
  type ConceptId,
  type MisconceptionId,
} from "@gaps/domain";
import { and, eq, inArray, ne } from "drizzle-orm";
import { backfillWorlds, deterministicWorldId } from "./backfill";
import { closeSqlClients, getDb, type DbClient } from "./client";
import { syncContent } from "./content-sync";
import { syncMethodV2FixturesToDb } from "./content-sync-v2";
import { hashPassword, hashPasswordSalted, hashPin } from "./crypto";
import { encryptTotpSecret, resolveTotpKey } from "./totp";
import { loadRootEnv } from "./env";
import { backfillGeneratedEvidenceAndReplay } from "./replay-e2";
import { getActiveMembership, startMembership } from "./repos/memberships";
import {
  attempts,
  bossBattles,
  cohorts,
  comebackCards,
  conceptBeliefs,
  consentRecords,
  events,
  featureFlags,
  itemInstances,
  learningSessions,
  organizations,
  practiceStatus,
  quests,
  reviewSchedule,
  sparksLedger,
  studentState,
  teacherCohorts,
  users,
  worlds,
} from "./schema";

export interface SeedResult {
  readonly orgId: string;
  readonly cohortId: string;
  readonly meeraId: string;
  readonly kabirId: string;
  readonly aaravId: string;
  readonly teacherId: string;
  readonly adminId: string;
}

/**
 * The seeded staff admin's TOTP secret (development and tests only; printed by the seed). Stored
 * encrypted with TOTP_SECRET_KEY, or the fixed development key when none is set.
 */
export const DEMO_ADMIN_TOTP_SECRET = "JBSWY3DPEHPK3PXP";

function demoAdminTotpSecretEnc(): string {
  const resolved = resolveTotpKey(process.env, true);
  if (!resolved.ok) throw new Error("TOTP_SECRET_KEY is set but is not 32 bytes of base64");
  return encryptTotpSecret(DEMO_ADMIN_TOTP_SECRET, resolved.key);
}

/**
 * Session 10: the demo seed (fixed PINs, passwords and a known TOTP secret) never runs in
 * production. The browser-test harness runs a production build on loopback and seeds its own
 * test database, so it is the one exception.
 */
export function assertDemoSeedAllowed(env: SwitchEnv = process.env): void {
  if (
    env.NODE_ENV === "production" &&
    !isLocalBrowserTestHarness(env) &&
    env.SEED_DEMO !== "true"
  ) {
    throw new Error("The demo seed never runs in production (NODE_ENV=production).");
  }
}

/**
 * Founder decision (16 Dec): DEMO7A class and teacher are seeded only when school features
 * are enabled. Explicit SCHOOL_FEATURES_ENABLED=false skips them; production defaults to false.
 */
export function isSchoolSeedEnabled(env: SwitchEnv = process.env): boolean {
  const raw = env.SCHOOL_FEATURES_ENABLED?.trim().toLowerCase();
  if (raw === "true") return true;
  if (raw === "false") return false;
  return env.NODE_ENV !== "production";
}

export async function seedDatabase(db: DbClient = getDb()): Promise<SeedResult> {
  assertDemoSeedAllowed();
  const schoolEnabled = isSchoolSeedEnabled();
  // 1. Sync Content
  await syncContent(db);

  // 2. Organization
  const orgId = "org_01J00000000000000000000001";
  await db
    .insert(organizations)
    .values({
      id: orgId,
      name: "Delhi Public Model School",
      region: "delhi",
      processorAgreementRef: "AGR-2026-DELHI-001",
    })
    .onConflictDoUpdate({
      target: organizations.id,
      set: {
        name: "Delhi Public Model School",
        region: "delhi",
        processorAgreementRef: "AGR-2026-DELHI-001",
      },
    });

  // 3. Shared IDs & Staff Admin (always seeded for Console access)
  const cohortId = "coh_01J00000000000000000000001";
  const meeraId = "stu_01J00000000000000000000001";
  const kabirId = "stu_01J00000000000000000000002";
  const aaravId = "stu_01J00000000000000000000003";
  const ananyaId = "stu_01J00000000000000000000004";
  const rohanId = "stu_01J00000000000000000000005";
  const priyaId = "stu_01J00000000000000000000006";
  const ashaId = "stu_01J00000000000000000000007";
  const raviId = "stu_01J00000000000000000000008";
  const teacherId = "usr_01J00000000000000000000001";
  const adminId = "usr_01J00000000000000000000002";

  await db
    .insert(users)
    .values({
      id: adminId,
      role: "staff_admin",
      orgId,
      displayName: "Staff Admin",
      email: "admin@demo.gaps",
      passwordHash: hashPassword("AdminDemo2026!"),
      totpSecretEnc: demoAdminTotpSecretEnc(),
      totpEnrolledAt: new Date(),
      status: "active",
      avatar: { color: "purple", icon: "shield" },
      settings: {},
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        orgId,
        displayName: "Staff Admin",
        email: "admin@demo.gaps",
        totpSecretEnc: demoAdminTotpSecretEnc(),
        totpLastStep: null,
        totpEnrolledAt: new Date(),
        status: "active",
      },
    });

  if (schoolEnabled) {
    // Cohort (7A)
    await db
      .insert(cohorts)
      .values({
        id: cohortId,
        orgId,
        name: "7A",
        grade: 7,
        joinCode: "DEMO7A",
        aiEnabled: false,
        solveEnabled: true,
      })
      .onConflictDoUpdate({
        target: cohorts.id,
        set: {
          name: "7A",
          grade: 7,
          joinCode: "DEMO7A",
          aiEnabled: false,
          solveEnabled: true,
          // Class join: every seed starts with joining off and no invite code.
          inviteCode: null,
          selfJoinEnabled: false,
          inviteCodeRotatedAt: null,
        },
      });

    // Clean non-seed test evidence for deterministic repeatability
    const nonSeedStudentIds = [kabirId, aaravId, ananyaId, rohanId, priyaId, ashaId];
    await db
      .delete(comebackCards)
      .where(inArray(comebackCards.studentId, [...nonSeedStudentIds, meeraId, raviId]));
    await db
      .delete(bossBattles)
      .where(inArray(bossBattles.studentId, [...nonSeedStudentIds, raviId]));
    await db.delete(quests).where(inArray(quests.studentId, [...nonSeedStudentIds, raviId]));
    await db
      .delete(reviewSchedule)
      .where(inArray(reviewSchedule.studentId, [...nonSeedStudentIds, raviId]));
    await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.studentId, nonSeedStudentIds));
    await db.delete(practiceStatus).where(inArray(practiceStatus.studentId, nonSeedStudentIds));
    await db.delete(attempts).where(inArray(attempts.studentId, nonSeedStudentIds));
    await db.delete(learningSessions).where(inArray(learningSessions.studentId, nonSeedStudentIds));
    await db.delete(sparksLedger).where(inArray(sparksLedger.studentId, nonSeedStudentIds));
    await db.delete(events).where(inArray(events.studentId, nonSeedStudentIds));
    await db.delete(worlds).where(inArray(worlds.studentId, nonSeedStudentIds));

    // Clean non-seed sessions, attempts and extra beliefs for Ravi
    const raviSeedSessionId = "ses_01J00000000000000000000002";
    await db
      .delete(worlds)
      .where(and(eq(worlds.studentId, raviId), ne(worlds.courseId, "MATH-FRACTIONS")));
    await db
      .delete(attempts)
      .where(and(eq(attempts.studentId, raviId), ne(attempts.sessionId, raviSeedSessionId)));
    await db
      .delete(learningSessions)
      .where(
        and(eq(learningSessions.studentId, raviId), ne(learningSessions.id, raviSeedSessionId)),
      );
    await db
      .delete(conceptBeliefs)
      .where(
        and(
          eq(conceptBeliefs.studentId, raviId),
          ne(conceptBeliefs.conceptId, "MATH-FRAC-ADDUNLIKE"),
        ),
      );
    await db.delete(practiceStatus).where(eq(practiceStatus.studentId, raviId));

    // Also clean non-seed sessions, attempts and extra beliefs for Meera
    const meeraSeedSessionId = "ses_01J00000000000000000000001";
    await db
      .delete(worlds)
      .where(and(eq(worlds.studentId, meeraId), ne(worlds.courseId, "MATH-FRACTIONS")));
    await db
      .delete(attempts)
      .where(and(eq(attempts.studentId, meeraId), ne(attempts.sessionId, meeraSeedSessionId)));
    await db.delete(bossBattles).where(eq(bossBattles.studentId, meeraId));
    await db.delete(quests).where(eq(quests.studentId, meeraId));
    await db
      .delete(learningSessions)
      .where(
        and(eq(learningSessions.studentId, meeraId), ne(learningSessions.id, meeraSeedSessionId)),
      );
    await db
      .delete(conceptBeliefs)
      .where(
        and(eq(conceptBeliefs.studentId, meeraId), ne(conceptBeliefs.conceptId, "MATH-FRAC-EQUIV")),
      );
    await db.delete(practiceStatus).where(eq(practiceStatus.studentId, meeraId));

    // Teacher
    await db
      .insert(users)
      .values({
        id: teacherId,
        role: "teacher",
        orgId,
        displayName: "Ananya Sharma",
        email: "teacher@demo.gaps",
        passwordHash: hashPassword("TeacherDemo2026!"),
        status: "active",
        avatar: { color: "teal", icon: "book" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Ananya Sharma",
          email: "teacher@demo.gaps",
          status: "active",
        },
      });

    // Teacher Cohort Link
    await db
      .insert(teacherCohorts)
      .values({
        teacherId,
        cohortId,
      })
      .onConflictDoNothing();

    // Meera
    await db
      .insert(users)
      .values({
        id: meeraId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Meera",
        username: "meera",
        pinHash: hashPin("333333"),
        status: "active",
        avatar: { color: "saffron", icon: "spark" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Meera",
          username: "meera",
          pinHash: hashPin("333333"),
          status: "active",
        },
      });

    // Kabir (pending consent)
    await db
      .insert(users)
      .values({
        id: kabirId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Kabir",
        username: "kabir",
        pinHash: hashPin("444444"),
        status: "pending_consent",
        avatar: { color: "blue", icon: "star" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Kabir",
          username: "kabir",
          pinHash: hashPin("444444"),
          status: "pending_consent",
        },
      });

    // Aarav
    await db
      .insert(users)
      .values({
        id: aaravId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Aarav",
        username: "aarav",
        pinHash: hashPin("121212"),
        status: "active",
        avatar: { color: "green", icon: "leaf" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Aarav",
          username: "aarav",
          pinHash: hashPin("121212"),
          status: "active",
        },
      });

    // Ananya (Tutor Active Learner)
    await db
      .insert(users)
      .values({
        id: ananyaId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Ananya",
        username: "ananya",
        pinHash: hashPin("555555"),
        status: "active",
        avatar: { color: "blue", icon: "book" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Ananya",
          username: "ananya",
          pinHash: hashPin("555555"),
          status: "active",
        },
      });

    // Rohan (Desktop E2E Science Learner)
    await db
      .insert(users)
      .values({
        id: rohanId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Rohan",
        username: "rohan",
        pinHash: hashPin("777777"),
        status: "active",
        avatar: { color: "purple", icon: "rocket" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Rohan",
          username: "rohan",
          pinHash: hashPin("777777"),
          status: "active",
        },
      });

    // Priya (Mobile E2E Science Learner)
    await db
      .insert(users)
      .values({
        id: priyaId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Priya",
        username: "priya",
        pinHash: hashPin("888888"),
        status: "active",
        avatar: { color: "teal", icon: "spark" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Priya",
          username: "priya",
          pinHash: hashPin("888888"),
          status: "active",
        },
      });

    // Asha (Cold-start First Visit Learner per SPEC §17)
    await db
      .insert(users)
      .values({
        id: ashaId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Asha",
        username: "asha",
        pinHash: hashPin("111111"),
        status: "active",
        avatar: { color: "saffron", icon: "star" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Asha",
          username: "asha",
          pinHash: hashPin("111111"),
          status: "active",
        },
      });

    // Ravi (Developing Learner; Comeback Pending After One More Correct per SPEC §17)
    await db
      .insert(users)
      .values({
        id: raviId,
        role: "student",
        orgId,
        cohortId,
        displayName: "Ravi",
        username: "ravi",
        pinHash: hashPin("222222"),
        status: "active",
        avatar: { color: "blue", icon: "rocket" },
        settings: {},
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Ravi",
          username: "ravi",
          pinHash: hashPin("222222"),
          status: "active",
        },
      });

    // 4b. Class memberships (class join amendment): each seeded class student has an active
    // provisioned membership, written through the same primitive the membership service uses, so
    // the users.cohort_id cache always equals it. Idempotent.
    const seededClassStudents = [
      meeraId,
      kabirId,
      aaravId,
      ananyaId,
      rohanId,
      priyaId,
      ashaId,
      raviId,
    ];
    for (const [index, studentId] of seededClassStudents.entries()) {
      if (await getActiveMembership(db, studentId)) continue;
      await db.transaction(async (tx) => {
        await startMembership(tx as unknown as DbClient, {
          id: `cmb_${makeUlid(Date.now(), createRng(Date.now() + index * 7919))}`,
          studentId,
          cohortId,
          source: "provisioned",
          joinedAt: new Date(),
        });
      });
    }

    // 5. Consent Records
    const consentMeeraId = "con_01J00000000000000000000001";
    await db
      .insert(consentRecords)
      .values({
        id: consentMeeraId,
        studentId: meeraId,
        scope: "core_learning",
        method: "school_paper",
        evidenceRef: "CONSENT-PAPER-MEERA-2026",
        recordedBy: teacherId,
        grantedAt: new Date("2026-10-01T09:00:00.000Z"),
      })
      .onConflictDoNothing();

    const consentAaravId = "con_01J00000000000000000000002";
    await db
      .insert(consentRecords)
      .values({
        id: consentAaravId,
        studentId: aaravId,
        scope: "core_learning",
        method: "school_paper",
        evidenceRef: "CONSENT-PAPER-AARAV-2026",
        recordedBy: teacherId,
        grantedAt: new Date("2026-10-01T09:00:00.000Z"),
      })
      .onConflictDoNothing();

    const consentAnanyaId = "con_01J00000000000000000000003";
    await db
      .insert(consentRecords)
      .values({
        id: consentAnanyaId,
        studentId: ananyaId,
        scope: "core_learning",
        method: "school_paper",
        evidenceRef: "CONSENT-PAPER-ANANYA-2026",
        recordedBy: teacherId,
        grantedAt: new Date("2026-10-01T09:00:00.000Z"),
      })
      .onConflictDoNothing();

    const consentRohanId = "con_01J00000000000000000000004";
    await db
      .insert(consentRecords)
      .values({
        id: consentRohanId,
        studentId: rohanId,
        scope: "core_learning",
        method: "school_paper",
        evidenceRef: "CONSENT-PAPER-ROHAN-2026",
        recordedBy: teacherId,
        grantedAt: new Date("2026-10-01T09:00:00.000Z"),
      })
      .onConflictDoNothing();

    const consentPriyaId = "con_01J00000000000000000000005";
    await db
      .insert(consentRecords)
      .values({
        id: consentPriyaId,
        studentId: priyaId,
        scope: "core_learning",
        method: "school_paper",
        evidenceRef: "CONSENT-PAPER-PRIYA-2026",
        recordedBy: teacherId,
        grantedAt: new Date("2026-10-01T09:00:00.000Z"),
      })
      .onConflictDoNothing();

    const consentAshaId = "con_01J00000000000000000000006";
    await db
      .insert(consentRecords)
      .values({
        id: consentAshaId,
        studentId: ashaId,
        scope: "core_learning",
        method: "school_paper",
        evidenceRef: "CONSENT-PAPER-ASHA-2026",
        recordedBy: teacherId,
        grantedAt: new Date("2026-10-01T09:00:00.000Z"),
      })
      .onConflictDoNothing();

    const consentRaviId = "con_01J00000000000000000000007";
    await db
      .insert(consentRecords)
      .values({
        id: consentRaviId,
        studentId: raviId,
        scope: "core_learning",
        method: "school_paper",
        evidenceRef: "CONSENT-PAPER-RAVI-2026",
        recordedBy: teacherId,
        grantedAt: new Date("2026-10-01T09:00:00.000Z"),
      })
      .onConflictDoNothing();

    // 6. Student State & Seeded Worlds (DEMO7A starts with Fractions world; self-signed-up learners have 0 worlds)
    const seededOnboardedAt = new Date("2026-11-01T00:00:00.000Z");
    const meeraWorldId = deterministicWorldId(`seeded-world:${meeraId}:MATH-FRACTIONS`);
    const aaravWorldId = deterministicWorldId(`seeded-world:${aaravId}:MATH-FRACTIONS`);
    const ananyaWorldId = deterministicWorldId(`seeded-world:${ananyaId}:MATH-FRACTIONS`);
    const kabirWorldId = deterministicWorldId(`seeded-world:${kabirId}:MATH-FRACTIONS`);
    const rohanWorldId = deterministicWorldId(`seeded-world:${rohanId}:MATH-FRACTIONS`);
    const priyaWorldId = deterministicWorldId(`seeded-world:${priyaId}:MATH-FRACTIONS`);
    const ashaWorldId = deterministicWorldId(`seeded-world:${ashaId}:MATH-FRACTIONS`);
    const raviWorldId = deterministicWorldId(`seeded-world:${raviId}:MATH-FRACTIONS`);

    await db
      .insert(studentState)
      .values({
        studentId: meeraId,
        stateVersion: 3,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 40,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
          sparksTotal: 40,
        },
      });

    await db
      .insert(studentState)
      .values({
        studentId: aaravId,
        stateVersion: 1,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 10,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
          sparksTotal: 10,
        },
      });

    await db
      .insert(studentState)
      .values({
        studentId: ananyaId,
        stateVersion: 1,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 10,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
          sparksTotal: 10,
        },
      });

    await db
      .insert(studentState)
      .values({
        studentId: kabirId,
        stateVersion: 0,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 0,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
        },
      });

    await db
      .insert(studentState)
      .values({
        studentId: rohanId,
        stateVersion: 1,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 10,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
          sparksTotal: 10,
        },
      });

    await db
      .insert(studentState)
      .values({
        studentId: priyaId,
        stateVersion: 1,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 10,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
          sparksTotal: 10,
        },
      });

    await db
      .insert(studentState)
      .values({
        studentId: ashaId,
        stateVersion: 0,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 0,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          stateVersion: 0,
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
          sparksTotal: 0,
        },
      });

    const raviSupportDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const raviRecentDate = new Date(Date.now() - 2 * 60 * 60 * 1000);

    await db
      .insert(studentState)
      .values({
        studentId: raviId,
        stateVersion: 2,
        learnerLevel: "7",
        onboardedAt: seededOnboardedAt,
        sparksTotal: 15,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          stateVersion: 2,
          learnerLevel: "7",
          onboardedAt: seededOnboardedAt,
          sparksTotal: 15,
        },
      });

    // 7. Seeded Session, Item Instances, Attempts, Events for Meera
    // Meera demonstrated MATH-FRAC-EQUIV 8 days ago
    const demonstratedDate = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);

    // Upsert seeded Fractions worlds for DEMO7A cohort students.
    // Clear prior non-seeded Fractions world rows for deterministic seed repeatability when id differs (e.g. post-migration)
    for (const wSeed of [
      {
        id: meeraWorldId,
        studentId: meeraId,
        focusConceptId: "MATH-FRAC-EQUIV",
        startConceptId: "MATH-FRAC-PART",
        quickCheckDoneAt: new Date("2026-11-06T09:30:00.000Z"),
        lastOpenedAt: new Date(demonstratedDate.getTime() + 8 * 60 * 1000),
      },
      {
        id: aaravWorldId,
        studentId: aaravId,
        focusConceptId: "MATH-FRAC-PART",
        startConceptId: "MATH-FRAC-PART",
        quickCheckDoneAt: new Date("2026-11-13T09:30:00.000Z"),
        lastOpenedAt: new Date("2026-11-13T09:30:00.000Z"),
      },
      {
        id: ananyaWorldId,
        studentId: ananyaId,
        focusConceptId: "MATH-FRAC-PART",
        startConceptId: "MATH-FRAC-PART",
        quickCheckDoneAt: new Date("2026-11-13T09:30:00.000Z"),
        lastOpenedAt: new Date("2026-11-13T09:30:00.000Z"),
      },
      {
        id: kabirWorldId,
        studentId: kabirId,
        focusConceptId: null,
        startConceptId: null,
        quickCheckDoneAt: null,
        lastOpenedAt: null,
      },
      {
        id: rohanWorldId,
        studentId: rohanId,
        focusConceptId: "MATH-FRAC-PART",
        startConceptId: "MATH-FRAC-PART",
        quickCheckDoneAt: new Date("2026-11-13T09:30:00.000Z"),
        lastOpenedAt: new Date("2026-11-13T09:30:00.000Z"),
      },
      {
        id: priyaWorldId,
        studentId: priyaId,
        focusConceptId: "MATH-FRAC-PART",
        startConceptId: "MATH-FRAC-PART",
        quickCheckDoneAt: new Date("2026-11-13T09:30:00.000Z"),
        lastOpenedAt: new Date("2026-11-13T09:30:00.000Z"),
      },
      {
        id: ashaWorldId,
        studentId: ashaId,
        focusConceptId: "MATH-FRAC-PART",
        startConceptId: null,
        quickCheckDoneAt: null,
        lastOpenedAt: null,
      },
      {
        id: raviWorldId,
        studentId: raviId,
        focusConceptId: "MATH-FRAC-ADDUNLIKE",
        startConceptId: "MATH-FRAC-PART",
        quickCheckDoneAt: raviSupportDate,
        lastOpenedAt: new Date(raviRecentDate.getTime() + 2 * 60 * 1000),
      },
    ]) {
      // Check if student already has a non-archived MATH-FRACTIONS world (e.g. migrated row with different ID)
      const [existingWorld] = await db
        .select()
        .from(worlds)
        .where(
          and(
            eq(worlds.studentId, wSeed.studentId),
            eq(worlds.courseId, "MATH-FRACTIONS"),
            ne(worlds.status, "archived"),
          ),
        )
        .limit(1);
      if (existingWorld) {
        await db
          .update(worlds)
          .set({
            origin: "seeded",
            focusConceptId: wSeed.focusConceptId,
            startConceptId: wSeed.startConceptId,
            quickCheckDoneAt: wSeed.quickCheckDoneAt,
            lastOpenedAt: wSeed.lastOpenedAt,
          })
          .where(eq(worlds.id, existingWorld.id));
      } else {
        await db.insert(worlds).values({
          id: wSeed.id,
          studentId: wSeed.studentId,
          courseId: "MATH-FRACTIONS",
          status: "active",
          origin: "seeded",
          pinned: false,
          focusConceptId: wSeed.focusConceptId,
          startConceptId: wSeed.startConceptId,
          quickCheckDoneAt: wSeed.quickCheckDoneAt,
          lastOpenedAt: wSeed.lastOpenedAt,
        });
      }
    }

    const [meeraWorld] = await db
      .select()
      .from(worlds)
      .where(
        and(
          eq(worlds.studentId, meeraId),
          eq(worlds.courseId, "MATH-FRACTIONS"),
          ne(worlds.status, "archived"),
        ),
      )
      .limit(1);
    const [raviWorld] = await db
      .select()
      .from(worlds)
      .where(
        and(
          eq(worlds.studentId, raviId),
          eq(worlds.courseId, "MATH-FRACTIONS"),
          ne(worlds.status, "archived"),
        ),
      )
      .limit(1);
    const activeMeeraWorldId = meeraWorld?.id ?? meeraWorldId;
    const activeRaviWorldId = raviWorld?.id ?? raviWorldId;

    const sessionId = "ses_01J00000000000000000000001";
    await db
      .insert(learningSessions)
      .values({
        id: sessionId,
        studentId: meeraId,
        worldId: activeMeeraWorldId,
        mode: "learn",
        focusConceptId: "MATH-FRAC-EQUIV",
        status: "completed",
        stepSeq: 3,
        counters: { completedSteps: 3 },
        startedAt: demonstratedDate,
        endedAt: new Date(demonstratedDate.getTime() + 15 * 60 * 1000),
      })
      .onConflictDoNothing();

    const item1Id = "itm_01J00000000000000000000001";
    const item2Id = "itm_01J00000000000000000000002";
    const item3Id = "itm_01J00000000000000000000003";

    await db
      .insert(itemInstances)
      .values([
        {
          id: item1Id,
          templateId: "MATH-FRAC-EQUIV/missing-numerator",
          templateVersion: 1,
          seed: 1001,
          conceptId: "MATH-FRAC-EQUIV",
          prompt: [{ t: "text", v: "1/2 = ☐/6" }],
          answer: { kind: "integer", value: "3" },
          hints: [[{ t: "text", v: "Hint 1" }]],
          workedExample: { steps: [], result: [{ t: "text", v: "Ex" }] },
        },
        {
          id: item2Id,
          templateId: "MATH-FRAC-EQUIV/missing-denominator",
          templateVersion: 1,
          seed: 1002,
          conceptId: "MATH-FRAC-EQUIV",
          prompt: [{ t: "text", v: "2/3 = 4/☐" }],
          answer: { kind: "integer", value: "6" },
          hints: [[{ t: "text", v: "Hint 1" }]],
          workedExample: { steps: [], result: [{ t: "text", v: "Ex" }] },
        },
        {
          id: item3Id,
          templateId: "MATH-FRAC-EQUIV/missing-denominator",
          templateVersion: 1,
          seed: 1003,
          conceptId: "MATH-FRAC-EQUIV",
          prompt: [{ t: "text", v: "3/4 = 9/☐" }],
          answer: { kind: "integer", value: "12" },
          hints: [[{ t: "text", v: "Hint 1" }]],
          workedExample: { steps: [], result: [{ t: "text", v: "Ex" }] },
        },
      ])
      .onConflictDoNothing();

    const att1Id = "att_01J00000000000000000000001";
    const att2Id = "att_01J00000000000000000000002";
    const att3Id = "att_01J00000000000000000000003";

    await db
      .insert(attempts)
      .values([
        {
          id: att1Id,
          sessionId,
          studentId: meeraId,
          worldId: activeMeeraWorldId,
          clientAttemptId: "11111111-1111-4111-8111-000000000001",
          stepSeq: 1,
          itemInstanceId: item1Id,
          conceptId: "MATH-FRAC-EQUIV",
          rawAnswer: "3",
          parsed: { kind: "integer", value: "3" },
          outcome: "correct",
          assistanceLevel: 0,
          tryNo: 1,
          isReview: false,
          evidenceGrade: "E1",
          contentTier: "T1",
          mode: "learn",
          verifierVersion: "verify-1.0",
          createdAt: new Date(demonstratedDate.getTime() + 2 * 60 * 1000),
        },
        {
          id: att2Id,
          sessionId,
          studentId: meeraId,
          worldId: activeMeeraWorldId,
          clientAttemptId: "11111111-1111-4111-8111-000000000002",
          stepSeq: 2,
          itemInstanceId: item2Id,
          conceptId: "MATH-FRAC-EQUIV",
          rawAnswer: "6",
          parsed: { kind: "integer", value: "6" },
          outcome: "correct",
          assistanceLevel: 0,
          tryNo: 1,
          isReview: false,
          evidenceGrade: "E1",
          contentTier: "T1",
          mode: "learn",
          verifierVersion: "verify-1.0",
          createdAt: new Date(demonstratedDate.getTime() + 5 * 60 * 1000),
        },
        {
          id: att3Id,
          sessionId,
          studentId: meeraId,
          worldId: activeMeeraWorldId,
          clientAttemptId: "11111111-1111-4111-8111-000000000003",
          stepSeq: 3,
          itemInstanceId: item3Id,
          conceptId: "MATH-FRAC-EQUIV",
          rawAnswer: "12",
          parsed: { kind: "integer", value: "12" },
          outcome: "correct",
          assistanceLevel: 0,
          tryNo: 1,
          isReview: false,
          evidenceGrade: "E1",
          contentTier: "T1",
          mode: "learn",
          verifierVersion: "verify-1.0",
          createdAt: new Date(demonstratedDate.getTime() + 8 * 60 * 1000),
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(events)
      .values([
        {
          id: "evt_01J00000000000000000000001",
          studentId: meeraId,
          sessionId,
          type: "belief_changed",
          payload: {
            conceptId: "MATH-FRAC-EQUIV",
            from: "not_assessed",
            to: "demonstrated",
          },
          createdAt: new Date(demonstratedDate.getTime() + 8 * 60 * 1000),
        },
        {
          id: "evt_01J00000000000000000000002",
          studentId: meeraId,
          sessionId,
          type: "sparks_awarded",
          payload: {
            sourceId: "att_01J00000000000000000000003",
            kind: "demonstrated",
            amount: 20,
          },
          createdAt: new Date(demonstratedDate.getTime() + 8 * 60 * 1000),
        },
      ])
      .onConflictDoNothing();

    // Sparks ledger entry
    await db
      .insert(sparksLedger)
      .values({
        id: "spk_01J00000000000000000000001",
        studentId: meeraId,
        sourceId: "att_01J00000000000000000000003",
        kind: "demonstrated",
        amount: 20,
      })
      .onConflictDoNothing();

    // 8. Concept Beliefs (Stored projection for Meera)
    await db
      .insert(conceptBeliefs)
      .values({
        studentId: meeraId,
        conceptId: "MATH-FRAC-EQUIV",
        status: "demonstrated",
        estimate: "0.8500",
        reliability: "supported",
        independentN: 3,
        independentCorrectN: 3,
        demonstratedAt: new Date(demonstratedDate.getTime() + 8 * 60 * 1000),
        lastEvidenceAt: new Date(demonstratedDate.getTime() + 8 * 60 * 1000),
        activeMisconceptionIds: [],
        policyVersion: "rules-1.0",
        version: 3,
      })
      .onConflictDoUpdate({
        target: [conceptBeliefs.studentId, conceptBeliefs.conceptId],
        set: {
          status: "demonstrated",
          estimate: "0.8500",
          reliability: "supported",
          independentN: 3,
          independentCorrectN: 3,
          demonstratedAt: new Date(demonstratedDate.getTime() + 8 * 60 * 1000),
        },
      });

    // 9. Review Schedule for Meera: Retention review due (+7 days from demonstration = 1 day ago)
    const retentionDueDate = new Date(demonstratedDate.getTime() + 7 * 24 * 60 * 60 * 1000);
    await db
      .insert(reviewSchedule)
      .values({
        id: "rev_01J00000000000000000000001",
        studentId: meeraId,
        conceptId: "MATH-FRAC-EQUIV",
        kind: "retention",
        dueAt: retentionDueDate,
        status: "due",
      })
      .onConflictDoNothing();

    // 10. Daily Quest for Today (Asia/Kolkata IST date, matching composeMultiWorldDailyQuest Worlds 4-slot layout)
    const todayStr = toIstDateString(new Date().toISOString());
    await db
      .insert(quests)
      .values({
        id: "qst_01J00000000000000000000001",
        studentId: meeraId,
        questDate: todayStr,
        slots: [
          {
            slotId: "slot_1_review",
            worldId: activeMeeraWorldId,
            worldTitle: "Fractions",
            worldIcon: "fractions",
            worldColour: "primary",
            title: "Review: Equivalent fractions",
            kind: "review",
            conceptId: "MATH-FRAC-EQUIV",
            completed: false,
          },
          {
            slotId: "slot_2_focus",
            worldId: activeMeeraWorldId,
            worldTitle: "Fractions",
            worldIcon: "fractions",
            worldColour: "primary",
            title: "Focus: Simplest form",
            kind: "focus",
            conceptId: "MATH-FRAC-SIMPLIFY",
            completed: false,
          },
          {
            slotId: "slot_3_focus",
            worldId: activeMeeraWorldId,
            worldTitle: "Fractions",
            worldIcon: "fractions",
            worldColour: "primary",
            title: "Focus: Simplest form",
            kind: "focus",
            conceptId: "MATH-FRAC-SIMPLIFY",
            completed: false,
          },
          {
            slotId: "slot_4_stretch",
            worldId: activeMeeraWorldId,
            worldTitle: "Fractions",
            worldIcon: "fractions",
            worldColour: "primary",
            title: "Stretch: Comparing fractions",
            kind: "stretch",
            conceptId: "MATH-FRAC-COMPARE",
            completed: false,
          },
        ],
        status: "in_progress",
      })
      .onConflictDoNothing();

    // 10b. Seeded ADDUNLIKE developing evidence for Ravi (2 misses 3d ago -> needs_support; 2 independent correct 2h ago -> developing)
    await db
      .insert(learningSessions)
      .values({
        id: raviSeedSessionId,
        studentId: raviId,
        worldId: activeRaviWorldId,
        mode: "learn",
        focusConceptId: "MATH-FRAC-ADDUNLIKE",
        status: "completed",
        stepSeq: 4,
        counters: { completedSteps: 4 },
        startedAt: raviSupportDate,
        endedAt: raviRecentDate,
      })
      .onConflictDoNothing();

    const raviItems = [
      {
        id: "itm_01J00000000000000000000011",
        templateId: "MATH-FRAC-ADDUNLIKE/one-multiple",
        templateVersion: 1,
        seed: 2001,
        conceptId: "MATH-FRAC-ADDUNLIKE",
        prompt: [{ t: "text", v: "1/2 + 1/4 = ?" }],
        answer: { kind: "rational", value: { n: 3, d: 4 }, form: "simplest" },
        hints: [[{ t: "text", v: "Rewrite 1/2 as 2/4 first." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "3/4" }] },
      },
      {
        id: "itm_01J00000000000000000000012",
        templateId: "MATH-FRAC-ADDUNLIKE/add-two",
        templateVersion: 1,
        seed: 2002,
        conceptId: "MATH-FRAC-ADDUNLIKE",
        prompt: [{ t: "text", v: "1/3 + 1/4 = ?" }],
        answer: { kind: "rational", value: { n: 7, d: 12 }, form: "simplest" },
        hints: [[{ t: "text", v: "Find the common denominator 12." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "7/12" }] },
      },
      {
        id: "itm_01J00000000000000000000013",
        templateId: "MATH-FRAC-ADDUNLIKE/one-multiple",
        templateVersion: 1,
        seed: 2003,
        conceptId: "MATH-FRAC-ADDUNLIKE",
        prompt: [{ t: "text", v: "1/3 + 1/6 = ?" }],
        answer: { kind: "rational", value: { n: 1, d: 2 }, form: "simplest" },
        hints: [[{ t: "text", v: "Rewrite 1/3 as 2/6." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "1/2" }] },
      },
      {
        id: "itm_01J00000000000000000000014",
        templateId: "MATH-FRAC-ADDUNLIKE/add-two",
        templateVersion: 1,
        seed: 2004,
        conceptId: "MATH-FRAC-ADDUNLIKE",
        prompt: [{ t: "text", v: "1/2 + 1/3 = ?" }],
        answer: { kind: "rational", value: { n: 5, d: 6 }, form: "simplest" },
        hints: [[{ t: "text", v: "Use 6 as the common denominator." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "5/6" }] },
      },
    ];
    await db.insert(itemInstances).values(raviItems).onConflictDoNothing();

    await db
      .insert(attempts)
      .values([
        {
          id: "att_01J00000000000000000000011",
          sessionId: raviSeedSessionId,
          studentId: raviId,
          worldId: activeRaviWorldId,
          clientAttemptId: "22222222-2222-4222-8222-000000000001",
          stepSeq: 1,
          itemInstanceId: raviItems[0]!.id,
          conceptId: "MATH-FRAC-ADDUNLIKE",
          rawAnswer: "2/6",
          parsed: { kind: "rational", n: 2, d: 6 },
          outcome: "incorrect",
          assistanceLevel: 0,
          tryNo: 1,
          isReview: false,
          evidenceGrade: "E1",
          contentTier: "T1",
          mode: "learn",
          verifierVersion: "verify-1.0",
          createdAt: raviSupportDate,
        },
        {
          id: "att_01J00000000000000000000012",
          sessionId: raviSeedSessionId,
          studentId: raviId,
          worldId: activeRaviWorldId,
          clientAttemptId: "22222222-2222-4222-8222-000000000002",
          stepSeq: 2,
          itemInstanceId: raviItems[1]!.id,
          conceptId: "MATH-FRAC-ADDUNLIKE",
          rawAnswer: "2/7",
          parsed: { kind: "rational", n: 2, d: 7 },
          outcome: "incorrect",
          assistanceLevel: 0,
          tryNo: 1,
          isReview: false,
          evidenceGrade: "E1",
          contentTier: "T1",
          mode: "learn",
          verifierVersion: "verify-1.0",
          createdAt: new Date(raviSupportDate.getTime() + 2 * 60 * 1000),
        },
        {
          id: "att_01J00000000000000000000013",
          sessionId: raviSeedSessionId,
          studentId: raviId,
          worldId: activeRaviWorldId,
          clientAttemptId: "22222222-2222-4222-8222-000000000003",
          stepSeq: 3,
          itemInstanceId: raviItems[2]!.id,
          conceptId: "MATH-FRAC-ADDUNLIKE",
          rawAnswer: "1/2",
          parsed: { kind: "rational", n: 1, d: 2 },
          outcome: "correct",
          assistanceLevel: 0,
          tryNo: 1,
          isReview: false,
          evidenceGrade: "E1",
          contentTier: "T1",
          mode: "learn",
          verifierVersion: "verify-1.0",
          createdAt: raviRecentDate,
        },
        {
          id: "att_01J00000000000000000000014",
          sessionId: raviSeedSessionId,
          studentId: raviId,
          worldId: activeRaviWorldId,
          clientAttemptId: "22222222-2222-4222-8222-000000000004",
          stepSeq: 4,
          itemInstanceId: raviItems[3]!.id,
          conceptId: "MATH-FRAC-ADDUNLIKE",
          rawAnswer: "5/6",
          parsed: { kind: "rational", n: 5, d: 6 },
          outcome: "correct",
          assistanceLevel: 0,
          tryNo: 1,
          isReview: false,
          evidenceGrade: "E1",
          contentTier: "T1",
          mode: "learn",
          verifierVersion: "verify-1.0",
          createdAt: new Date(raviRecentDate.getTime() + 2 * 60 * 1000),
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(conceptBeliefs)
      .values({
        studentId: raviId,
        conceptId: "MATH-FRAC-ADDUNLIKE",
        status: "developing",
        estimate: "0.5000",
        reliability: "supported",
        independentN: 4,
        independentCorrectN: 2,
        firstNeedsSupportAt: new Date(raviSupportDate.getTime() + 2 * 60 * 1000),
        lastEvidenceAt: new Date(raviRecentDate.getTime() + 2 * 60 * 1000),
        activeMisconceptionIds: [],
        policyVersion: "rules-1.0",
        version: 4,
      })
      .onConflictDoUpdate({
        target: [conceptBeliefs.studentId, conceptBeliefs.conceptId],
        set: {
          status: "developing",
          estimate: "0.5000",
          reliability: "supported",
          independentN: 4,
          independentCorrectN: 2,
          demonstratedAt: null,
          retainedAt: null,
          firstNeedsSupportAt: new Date(raviSupportDate.getTime() + 2 * 60 * 1000),
          lastEvidenceAt: new Date(raviRecentDate.getTime() + 2 * 60 * 1000),
          activeMisconceptionIds: [],
          version: 4,
        },
      });
  }

  // 11. Feature Flags
  await db
    .insert(featureFlags)
    .values([
      {
        key: "llm_kill_switch",
        value: { enabled: false },
        updatedBy: adminId,
      },
      {
        key: "intel_kill_switch",
        value: { enabled: false },
        updatedBy: adminId,
      },
      {
        key: "solve_enabled_global",
        value: { enabled: true },
        updatedBy: adminId,
      },
    ])
    .onConflictDoNothing();

  const rawIntelModeDev = (process.env.INTEL_MODE_DEV ?? "off").trim().toLowerCase();
  const individualIntelMode: "off" | "shadow" | "on" =
    rawIntelModeDev === "shadow" || rawIntelModeDev === "on" ? rawIntelModeDev : "off";

  await db
    .insert(featureFlags)
    .values({
      key: "individual_intel_mode",
      value: { mode: individualIntelMode },
      updatedBy: adminId,
    })
    .onConflictDoUpdate({
      target: featureFlags.key,
      set: {
        value: { mode: individualIntelMode },
        updatedBy: adminId,
        updatedAt: new Date(),
      },
    });

  await db
    .insert(featureFlags)
    .values({
      key: "individual_ai_enabled",
      value: { enabled: process.env.INDIVIDUAL_LEARNER_AI === "true" },
      updatedBy: adminId,
    })
    .onConflictDoUpdate({
      target: featureFlags.key,
      set: {
        value: { enabled: process.env.INDIVIDUAL_LEARNER_AI === "true" },
        updatedBy: adminId,
        updatedAt: new Date(),
      },
    });

  // 11b. Dev-only busy individual learner ("Devika") for trying the populated /home dashboard
  if (process.env.NODE_ENV !== "production") {
    const devikaId = "stu_01J00000000000000000000009";
    const devikaNow = new Date();
    const dayMs = 24 * 60 * 60 * 1000;
    const minMs = 60 * 1000;
    const dayMinus3 = new Date(devikaNow.getTime() - 3 * dayMs);
    const dayMinus2 = new Date(devikaNow.getTime() - 2 * dayMs);
    const dayMinus1 = new Date(devikaNow.getTime() - 1 * dayMs);
    const day0 = new Date(devikaNow.getTime() - 2 * 60 * minMs);
    const devikaPasswordHash = await hashPasswordSalted("BusyLearner2026!");

    await db
      .insert(users)
      .values({
        id: devikaId,
        role: "student",
        orgId: null,
        cohortId: null,
        displayName: "Devika",
        email: "dev.busy@gaps.local",
        passwordHash: devikaPasswordHash,
        status: "active",
        birthYear: devikaNow.getUTCFullYear() - 14,
        birthMonth: 6,
        emailVerifiedAt: devikaNow,
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          displayName: "Devika",
          email: "dev.busy@gaps.local",
          passwordHash: devikaPasswordHash,
          status: "active",
          cohortId: null,
        },
      });

    await db
      .insert(studentState)
      .values({
        studentId: devikaId,
        learnerLevel: "8",
        onboardedAt: devikaNow,
        sparksTotal: 45,
      })
      .onConflictDoUpdate({
        target: studentState.studentId,
        set: {
          learnerLevel: "8",
          onboardedAt: devikaNow,
          sparksTotal: 45,
        },
      });

    await db
      .insert(consentRecords)
      .values({
        id: "con_01J00000000000000000000091",
        studentId: devikaId,
        scope: "core_learning",
        method: "self_online",
        evidenceRef: "open-signup",
        recordedBy: devikaId,
        grantedAt: devikaNow,
      })
      .onConflictDoNothing();

    const devikaWorldsSeed = [
      {
        id: "wld_01J00000000000000000000091",
        courseId: "MATH-FRACTIONS",
        focusConceptId: "MATH-FRAC-SIMPLIFY",
        startConceptId: "MATH-FRAC-PART",
        lastOpenedAt: day0,
      },
      {
        id: "wld_01J00000000000000000000092",
        courseId: "SCI-ELECTRICITY",
        focusConceptId: "SCI-ELEC-CIRCUITS",
        startConceptId: "SCI-ELEC-CIRCUITS",
        lastOpenedAt: day0,
      },
    ] as const;

    const devikaWorldIds = new Map<string, string>();
    for (const w of devikaWorldsSeed) {
      const [existingWorld] = await db
        .select()
        .from(worlds)
        .where(
          and(
            eq(worlds.studentId, devikaId),
            eq(worlds.courseId, w.courseId),
            ne(worlds.status, "archived"),
          ),
        )
        .limit(1);
      if (existingWorld) {
        devikaWorldIds.set(w.courseId, existingWorld.id);
      } else {
        await db
          .insert(worlds)
          .values({
            id: w.id,
            studentId: devikaId,
            courseId: w.courseId,
            status: "active",
            origin: "seeded",
            focusConceptId: w.focusConceptId,
            startConceptId: w.startConceptId,
            lastOpenedAt: w.lastOpenedAt,
          })
          .onConflictDoNothing();
        devikaWorldIds.set(w.courseId, w.id);
      }
    }

    const mathWorldId = devikaWorldIds.get("MATH-FRACTIONS")!;
    const elecWorldId = devikaWorldIds.get("SCI-ELECTRICITY")!;

    await db
      .insert(learningSessions)
      .values([
        {
          id: "ses_01J00000000000000000000091",
          studentId: devikaId,
          worldId: mathWorldId,
          mode: "learn",
          focusConceptId: "MATH-FRAC-PART",
          status: "completed",
          stepSeq: 3,
          counters: { completedSteps: 3 },
          startedAt: dayMinus3,
          endedAt: new Date(dayMinus3.getTime() + 9 * minMs),
        },
        {
          id: "ses_01J00000000000000000000092",
          studentId: devikaId,
          worldId: mathWorldId,
          mode: "learn",
          focusConceptId: "MATH-FRAC-EQUIV",
          status: "completed",
          stepSeq: 2,
          counters: { completedSteps: 2 },
          startedAt: dayMinus2,
          endedAt: new Date(dayMinus2.getTime() + 8 * minMs),
        },
        {
          id: "ses_01J00000000000000000000093",
          studentId: devikaId,
          worldId: mathWorldId,
          mode: "learn",
          focusConceptId: "MATH-FRAC-EQUIV",
          status: "completed",
          stepSeq: 2,
          counters: { completedSteps: 2 },
          startedAt: dayMinus1,
          endedAt: new Date(dayMinus1.getTime() + 10 * minMs),
        },
        {
          id: "ses_01J00000000000000000000094",
          studentId: devikaId,
          worldId: elecWorldId,
          mode: "learn",
          focusConceptId: "SCI-ELEC-CIRCUITS",
          status: "completed",
          stepSeq: 1,
          counters: { completedSteps: 1 },
          startedAt: day0,
          endedAt: new Date(day0.getTime() + 7 * minMs),
        },
      ])
      .onConflictDoNothing();

    const devikaItems = [
      {
        id: "itm_01J00000000000000000000091",
        templateId: "MATH-FRAC-PART/identify-shape",
        templateVersion: 1,
        seed: 9001,
        conceptId: "MATH-FRAC-PART",
        prompt: [{ t: "text", v: "What fraction of the bar is shaded (2 of 5 parts)?" }],
        answer: { kind: "rational", value: { n: 2, d: 5 }, form: "simplest" },
        hints: [[{ t: "text", v: "Count the shaded parts over total equal parts." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "2/5" }] },
      },
      {
        id: "itm_01J00000000000000000000092",
        templateId: "MATH-FRAC-PART/identify-shape",
        templateVersion: 1,
        seed: 9002,
        conceptId: "MATH-FRAC-PART",
        prompt: [{ t: "text", v: "What fraction of the circle is shaded (3 of 4 parts)?" }],
        answer: { kind: "rational", value: { n: 3, d: 4 }, form: "simplest" },
        hints: [[{ t: "text", v: "Total equal parts go on the bottom." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "3/4" }] },
      },
      {
        id: "itm_01J00000000000000000000093",
        templateId: "MATH-FRAC-PART/collection",
        templateVersion: 1,
        seed: 9003,
        conceptId: "MATH-FRAC-PART",
        prompt: [{ t: "text", v: "3 of 8 marbles are red. What fraction are red?" }],
        answer: { kind: "rational", value: { n: 3, d: 8 }, form: "simplest" },
        hints: [[{ t: "text", v: "Count all marbles together for the denominator." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "3/8" }] },
      },
      {
        id: "itm_01J00000000000000000000094",
        templateId: "MATH-FRAC-EQUIV/missing-numerator",
        templateVersion: 1,
        seed: 9004,
        conceptId: "MATH-FRAC-EQUIV",
        prompt: [{ t: "text", v: "1/2 = ☐/6" }],
        answer: { kind: "integer", value: "3" },
        hints: [[{ t: "text", v: "Multiply top and bottom by the same number." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "3" }] },
      },
      {
        id: "itm_01J00000000000000000000095",
        templateId: "MATH-FRAC-EQUIV/missing-numerator",
        templateVersion: 1,
        seed: 9005,
        conceptId: "MATH-FRAC-EQUIV",
        prompt: [{ t: "text", v: "2/3 = ☐/9" }],
        answer: { kind: "integer", value: "6" },
        hints: [[{ t: "text", v: "Multiply numerator and denominator by 3." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "6" }] },
      },
      {
        id: "itm_01J00000000000000000000096",
        templateId: "MATH-FRAC-EQUIV/missing-denominator",
        templateVersion: 1,
        seed: 9006,
        conceptId: "MATH-FRAC-EQUIV",
        prompt: [{ t: "text", v: "3/4 = 9/☐" }],
        answer: { kind: "integer", value: "12" },
        hints: [[{ t: "text", v: "Multiply top and bottom by 3." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "12" }] },
      },
      {
        id: "itm_01J00000000000000000000097",
        templateId: "tpl_adp_circuits_continuity",
        templateVersion: 1,
        seed: 9007,
        conceptId: "SCI-ELEC-CIRCUITS",
        prompt: [{ t: "text", v: "Why does the bulb stay unlit when the switch is open?" }],
        answer: { kind: "mc", value: "A" },
        hints: [[{ t: "text", v: "Follow the complete path from cell back to cell." }]],
        workedExample: { steps: [], result: [{ t: "text", v: "An open switch breaks the loop." }] },
      },
    ];
    await db.insert(itemInstances).values(devikaItems).onConflictDoNothing();

    const devikaAttemptsSeed = [
      {
        id: "att_01J00000000000000000000091",
        sessionId: "ses_01J00000000000000000000091",
        studentId: devikaId,
        worldId: mathWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000091",
        stepSeq: 1,
        itemInstanceId: "itm_01J00000000000000000000091",
        templateId: "MATH-FRAC-PART/identify-shape",
        conceptId: "MATH-FRAC-PART" as ConceptId,
        rawAnswer: "2/5",
        parsed: { kind: "rational", n: 2, d: 5 },
        outcome: "correct" as const,
        misconceptionId: null,
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(dayMinus3.getTime() + 2 * minMs),
      },
      {
        id: "att_01J00000000000000000000092",
        sessionId: "ses_01J00000000000000000000091",
        studentId: devikaId,
        worldId: mathWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000092",
        stepSeq: 2,
        itemInstanceId: "itm_01J00000000000000000000092",
        templateId: "MATH-FRAC-PART/identify-shape",
        conceptId: "MATH-FRAC-PART" as ConceptId,
        rawAnswer: "3/4",
        parsed: { kind: "rational", n: 3, d: 4 },
        outcome: "correct" as const,
        misconceptionId: null,
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(dayMinus3.getTime() + 5 * minMs),
      },
      {
        id: "att_01J00000000000000000000093",
        sessionId: "ses_01J00000000000000000000092",
        studentId: devikaId,
        worldId: mathWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000093",
        stepSeq: 1,
        itemInstanceId: "itm_01J00000000000000000000093",
        templateId: "MATH-FRAC-PART/collection",
        conceptId: "MATH-FRAC-PART" as ConceptId,
        rawAnswer: "3/8",
        parsed: { kind: "rational", n: 3, d: 8 },
        outcome: "correct" as const,
        misconceptionId: null,
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(dayMinus2.getTime() + 2 * minMs),
      },
      {
        id: "att_01J00000000000000000000094",
        sessionId: "ses_01J00000000000000000000092",
        studentId: devikaId,
        worldId: mathWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000094",
        stepSeq: 2,
        itemInstanceId: "itm_01J00000000000000000000094",
        templateId: "MATH-FRAC-EQUIV/missing-numerator",
        conceptId: "MATH-FRAC-EQUIV" as ConceptId,
        rawAnswer: "5",
        parsed: { kind: "integer", value: "5" },
        outcome: "incorrect" as const,
        misconceptionId: "MC-EQUIV-ADDITIVE",
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(dayMinus2.getTime() + 6 * minMs),
      },
      {
        id: "att_01J00000000000000000000095",
        sessionId: "ses_01J00000000000000000000093",
        studentId: devikaId,
        worldId: mathWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000095",
        stepSeq: 1,
        itemInstanceId: "itm_01J00000000000000000000094",
        templateId: "MATH-FRAC-EQUIV/missing-numerator",
        conceptId: "MATH-FRAC-EQUIV" as ConceptId,
        rawAnswer: "3",
        parsed: { kind: "integer", value: "3" },
        outcome: "correct" as const,
        misconceptionId: null,
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(dayMinus1.getTime() + 2 * minMs),
      },
      {
        id: "att_01J00000000000000000000096",
        sessionId: "ses_01J00000000000000000000093",
        studentId: devikaId,
        worldId: mathWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000096",
        stepSeq: 2,
        itemInstanceId: "itm_01J00000000000000000000095",
        templateId: "MATH-FRAC-EQUIV/missing-numerator",
        conceptId: "MATH-FRAC-EQUIV" as ConceptId,
        rawAnswer: "6",
        parsed: { kind: "integer", value: "6" },
        outcome: "correct" as const,
        misconceptionId: null,
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(dayMinus1.getTime() + 5 * minMs),
      },
      {
        id: "att_01J00000000000000000000097",
        sessionId: "ses_01J00000000000000000000093",
        studentId: devikaId,
        worldId: mathWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000097",
        stepSeq: 3,
        itemInstanceId: "itm_01J00000000000000000000096",
        templateId: "MATH-FRAC-EQUIV/missing-denominator",
        conceptId: "MATH-FRAC-EQUIV" as ConceptId,
        rawAnswer: "12",
        parsed: { kind: "integer", value: "12" },
        outcome: "correct" as const,
        misconceptionId: null,
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(dayMinus1.getTime() + 8 * minMs),
      },
      {
        id: "att_01J00000000000000000000098",
        sessionId: "ses_01J00000000000000000000094",
        studentId: devikaId,
        worldId: elecWorldId,
        clientAttemptId: "99999999-9999-4999-8999-000000000098",
        stepSeq: 1,
        itemInstanceId: "itm_01J00000000000000000000097",
        templateId: "tpl_adp_circuits_continuity",
        conceptId: "SCI-ELEC-CIRCUITS" as ConceptId,
        rawAnswer: "A",
        parsed: { kind: "mc", choiceId: "A" },
        outcome: "correct" as const,
        misconceptionId: null,
        assistanceLevel: 0 as const,
        tryNo: 1 as const,
        isReview: false,
        evidenceGrade: "E1" as const,
        contentTier: "T1" as const,
        mode: "learn" as const,
        verifierVersion: "verify-1.0",
        createdAt: new Date(day0.getTime() + 3 * minMs),
      },
    ];

    await db
      .insert(attempts)
      .values(
        devikaAttemptsSeed.map(({ templateId: _tpl, misconceptionId, ...row }) => ({
          ...row,
          misconceptionId,
        })),
      )
      .onConflictDoNothing();

    const checkedForReplay: CheckedAttempt[] = devikaAttemptsSeed.map((a) => ({
      attemptId: a.id,
      studentId: a.studentId,
      sessionId: a.sessionId,
      clientAttemptId: a.clientAttemptId,
      itemInstanceId: a.itemInstanceId,
      templateId: a.templateId,
      conceptId: a.conceptId,
      mode: a.mode,
      outcome: a.outcome,
      ...(a.misconceptionId ? { misconceptionId: a.misconceptionId as MisconceptionId } : {}),
      assistance: a.assistanceLevel,
      tryNo: a.tryNo,
      isReview: a.isReview,
      evidenceGrade: a.evidenceGrade,
      contentTier: a.contentTier,
      verifierVersion: "verify-1.0" as const,
      at: a.createdAt.toISOString(),
    }));

    for (const [cid, templatesCount] of [
      ["MATH-FRAC-PART", 3],
      ["MATH-FRAC-EQUIV", 3],
      ["SCI-ELEC-CIRCUITS", 2],
    ] as const) {
      const replayed = replayBeliefs(cid as ConceptId, checkedForReplay, {
        templatesForConcept: templatesCount,
      });
      const pub = toPublicBelief(replayed);
      const indAttempts = replayed.history.filter((x) => x.assistance === 0);
      const independentN = indAttempts.length;
      const independentCorrectN = indAttempts.filter((x) => x.outcome === "correct").length;
      const lastAttemptAt = replayed.history.at(-1)?.at ?? null;
      const estimateStr = pub.estimate !== null ? pub.estimate.toFixed(4) : null;

      await db
        .insert(conceptBeliefs)
        .values({
          studentId: devikaId,
          conceptId: cid,
          status: pub.status,
          estimate: estimateStr,
          reliability: pub.reliability,
          independentN,
          independentCorrectN,
          demonstratedAt: pub.demonstratedAt ? new Date(pub.demonstratedAt) : null,
          retainedAt: pub.retainedAt ? new Date(pub.retainedAt) : null,
          firstNeedsSupportAt: pub.firstNeedsSupportAt ? new Date(pub.firstNeedsSupportAt) : null,
          lastEvidenceAt: lastAttemptAt ? new Date(lastAttemptAt) : null,
          activeMisconceptionIds: [...pub.activeMisconceptionIds],
          policyVersion: pub.policyVersion,
          version: pub.version,
        })
        .onConflictDoUpdate({
          target: [conceptBeliefs.studentId, conceptBeliefs.conceptId],
          set: {
            status: pub.status,
            estimate: estimateStr,
            reliability: pub.reliability,
            independentN,
            independentCorrectN,
            demonstratedAt: pub.demonstratedAt ? new Date(pub.demonstratedAt) : null,
            retainedAt: pub.retainedAt ? new Date(pub.retainedAt) : null,
            firstNeedsSupportAt: pub.firstNeedsSupportAt ? new Date(pub.firstNeedsSupportAt) : null,
            lastEvidenceAt: lastAttemptAt ? new Date(lastAttemptAt) : null,
            activeMisconceptionIds: [...pub.activeMisconceptionIds],
            policyVersion: pub.policyVersion,
            version: pub.version,
          },
        });
    }

    await db
      .insert(reviewSchedule)
      .values({
        id: "rev_01J00000000000000000000091",
        studentId: devikaId,
        conceptId: "MATH-FRAC-PART",
        kind: "retention",
        dueAt: new Date(devikaNow.getTime() - 2 * 60 * minMs),
        status: "due",
      })
      .onConflictDoNothing();

    await db
      .insert(sparksLedger)
      .values([
        {
          id: "spk_01J00000000000000000000091",
          studentId: devikaId,
          sourceId: "att_01J00000000000000000000093",
          kind: "demonstrated",
          amount: 20,
        },
        {
          id: "spk_01J00000000000000000000092",
          studentId: devikaId,
          sourceId: "att_01J00000000000000000000097",
          kind: "demonstrated",
          amount: 25,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(comebackCards)
      .values({
        id: "cmb_01J00000000000000000000091",
        studentId: devikaId,
        conceptId: "MATH-FRAC-EQUIV",
        transitionEventId: "evt_devika_comeback_01",
        pastAttemptIds: ["att_01J00000000000000000000094"],
        presentAttemptIds: [
          "att_01J00000000000000000000095",
          "att_01J00000000000000000000096",
          "att_01J00000000000000000000097",
        ],
        message: {
          headline: "You turned Equivalent fractions around!",
          story: "You revisited a tricky step and got three right on your own.",
          badge: "comeback",
        },
      })
      .onConflictDoNothing();
  }

  // 12. Idempotent Worlds Backfill (links any open-topic sessions, attempts, quests, boss battles)
  await backfillWorlds(db);

  // 13. Idempotent E2 backfill & E1-only belief replay (§A20.6)
  await backfillGeneratedEvidenceAndReplay(db);

  // 14. Optional Content Standard v2 fixture world sync (dev only, METHOD_V2_FIXTURE_WORLD=true)
  await syncMethodV2FixturesToDb(db);

  return {
    orgId,
    cohortId,
    meeraId,
    kabirId,
    aaravId,
    teacherId,
    adminId,
  };
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  loadRootEnv();
  seedDatabase()
    .then(async (_res) => {
      process.stdout.write(`✓ Database seeded successfully.\n`);
      process.stdout.write(`  - Demo Cohort: 7A (join code DEMO7A)\n`);
      process.stdout.write(
        `  - Students: Asha (PIN 111111), Ravi (PIN 222222), Meera (PIN 333333), Kabir (PIN 444444), Aarav (PIN 121212)\n`,
      );
      process.stdout.write(`  - Teacher: teacher@demo.gaps (password TeacherDemo2026!)\n`);
      process.stdout.write(
        `  - Admin: admin@demo.gaps (password AdminDemo2026!, TOTP secret ${DEMO_ADMIN_TOTP_SECRET}, dev only)\n`,
      );
      await closeSqlClients();
      process.exitCode = 0;
    })
    .catch(async (err: unknown) => {
      process.stderr.write(`✗ Seed failed: ${err instanceof Error ? err.message : String(err)}\n`);
      await closeSqlClients();
      process.exitCode = 1;
    });
}
