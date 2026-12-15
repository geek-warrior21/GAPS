import { NextResponse } from "next/server";
import { AddStudentRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { assertCanAccessCohort, requirePrincipal } from "@/server/auth/guard";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";
import {
  and,
  createOrUnarchiveWorld,
  createStudentRepo,
  eq,
  getDb,
  hashPin,
  users,
} from "@gaps/db";
import { entryConcept, makeId } from "@gaps/domain";
import { cryptoRng } from "@/server/auth/learner";
import { provisionMembership } from "@/server/classes/membership";
import { getCatalogCourses } from "@/server/worlds/catalog";
import { loadCourseGraph, toDomainConcepts } from "@/server/worlds/course-graph";

export async function POST(req: Request, { params }: { params: Promise<{ cohortId: string }> }) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    const { cohortId } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const db = getDb();

    const cohort = await assertCanAccessCohort(principal, cohortId, db);

    const body: unknown = await req.json();
    const parsed = AddStudentRequestSchema.parse(body);

    // Check username uniqueness in cohort
    const existing = await db
      .select()
      .from(users)
      .where(and(eq(users.cohortId, cohortId), eq(users.username, parsed.username)))
      .limit(1);

    if (existing[0]) {
      return NextResponse.json(
        {
          error: {
            code: "CONFLICT",
            message: `Username '${parsed.username}' is already taken in this cohort`,
          },
        },
        { status: 409 },
      );
    }

    const studentId = `stu_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const pinHash = hashPin(parsed.pin);

    // The class link is written by the membership service (provisioned membership + cache).
    const created = await db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [row] = await tx
        .insert(users)
        .values({
          id: studentId,
          role: "student",
          orgId: cohort.orgId,
          cohortId: null,
          displayName: parsed.displayName,
          username: parsed.username,
          pinHash,
          status: "pending_consent",
        })
        .returning();
      if (!row) {
        throw new Error("Failed to create student");
      }
      await provisionMembership(tx, { studentId, cohortId, actorId: principal.userId });
      return { ...row, cohortId };
    });

    // Initialize student state and default curated world for the cohort grade (never hardcoding course/concept IDs)
    const studentRepo = createStudentRepo(studentId, db);
    await studentRepo.ensureStudentState({
      learnerLevel: String(cohort.grade),
      onboardedAt: new Date(),
    });
    const { courses: gradeCourses } = await getCatalogCourses({ level: String(cohort.grade) }, db);
    const defaultCourse = gradeCourses.find((c) => c.kind === "curated");
    if (defaultCourse) {
      const graph = await loadCourseGraph(defaultCourse.id, db);
      const initialFocus = entryConcept(toDomainConcepts(graph), cohort.grade);
      await createOrUnarchiveWorld(db, {
        id: makeId("world", Date.now(), cryptoRng),
        studentId,
        courseId: defaultCourse.id,
        origin: "seeded",
        focusConceptId: initialFocus,
        startConceptId: initialFocus,
      });
    }

    return NextResponse.json(
      {
        student: {
          id: created.id,
          displayName: created.displayName,
          username: created.username,
          status: created.status,
          cohortId: created.cohortId,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
