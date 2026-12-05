import type { UserRole } from "@gaps/contracts";
import { and, cohorts, createTeacherRepo, eq, getDb, isNull, users, type DbClient } from "@gaps/db";
import { AuthError } from "./service";
import { verifySessionToken, type Principal } from "./session";
import { resolveLearnerSchool } from "../classes/school";

export function extractTokenFromRequest(req: Request): string | null {
  // 1. Try Cookie header
  const cookieHeader = req.headers.get("cookie");
  if (cookieHeader) {
    const cookies = cookieHeader.split(";").map((c) => c.trim());
    for (const cookie of cookies) {
      if (cookie.startsWith("gaps_session=")) {
        const token = cookie.slice("gaps_session=".length).trim();
        if (token) return token;
      }
    }
  }

  // 2. Try Authorization: Bearer <token>
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice("bearer ".length).trim();
    if (token) return token;
  }

  return null;
}

export async function getPrincipal(req: Request): Promise<Principal | null> {
  const token = extractTokenFromRequest(req);
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

export async function requirePrincipal(
  req: Request,
  allowedRoles?: readonly UserRole[],
  options: { readonly allowDeletionPending?: boolean } = {},
): Promise<Principal> {
  const principal = await getPrincipal(req);

  if (!principal) {
    throw new AuthError("Authentication required", 401, "UNAUTHORIZED");
  }

  // G3 (E4.3): during the 72-hour cool-down an account can only read /me, restore or sign out.
  if (principal.status === "deletion_pending" && !options.allowDeletionPending) {
    throw new AuthError("This account is waiting to be deleted.", 403, "ACCOUNT_DELETION_PENDING");
  }

  if (allowedRoles && !allowedRoles.includes(principal.role)) {
    throw new AuthError(`Access denied for role '${principal.role}'`, 403, "FORBIDDEN");
  }

  return principal;
}

/**
 * Pilot Console guard: requires an authenticated `staff_admin` (today's staff authentication).
 * Staff TOTP is a logged follow-up (I7 rev 2: not built in I7).
 */
export async function requireStaffConsole(req: Request): Promise<Principal> {
  return requirePrincipal(req, ["staff_admin"]);
}

export function requireCoreConsent(principal: Principal): void {
  if (principal.role === "student" && !principal.consents.includes("core_learning")) {
    throw new AuthError(
      "Waiting for parent or guardian consent before learning sessions can start.",
      403,
      "CONSENT_REQUIRED",
    );
  }
}

/**
 * Verifies the authenticated principal may access the given cohort:
 * - teachers must be explicitly assigned to the cohort
 * - staff_admins must belong to the cohort's organisation
 */
export async function assertCanAccessCohort(
  principal: Principal,
  cohortId: string,
  db: DbClient = getDb(),
): Promise<typeof cohorts.$inferSelect> {
  if (principal.role === "teacher") {
    const teacherRepo = createTeacherRepo(principal.userId, db);
    const isAssigned = await teacherRepo.isAssignedToCohort(cohortId);
    if (!isAssigned) {
      // SPEC §26 S10: out-of-scope access is indistinguishable from a missing cohort.
      throw new AuthError("Cohort not found", 404, "NOT_FOUND");
    }
  } else if (principal.role !== "staff_admin") {
    throw new AuthError(`Access denied for role '${principal.role}'`, 403, "FORBIDDEN");
  }

  const [cohort] = await db.select().from(cohorts).where(eq(cohorts.id, cohortId)).limit(1);
  if (!cohort) {
    throw new AuthError("Cohort not found", 404, "NOT_FOUND");
  }

  if (principal.role === "staff_admin") {
    if (!principal.orgId || cohort.orgId !== principal.orgId) {
      throw new AuthError("Cohort not found", 404, "NOT_FOUND");
    }
  }

  return cohort;
}

/**
 * Verifies the authenticated principal may access a student's records or evidence:
 * - students may access only themselves
 * - teachers may access only students in their assigned cohorts
 * - staff_admins may access only students in their own organisation
 */
export async function assertCanAccessStudent(
  principal: Principal,
  studentId: string,
  db: DbClient = getDb(),
): Promise<typeof users.$inferSelect> {
  if (principal.role === "student") {
    if (principal.userId !== studentId) {
      // SPEC §26 S9/S10: never confirm that another learner exists.
      throw new AuthError("Student not found", 404, "NOT_FOUND");
    }
  } else if (principal.role === "teacher") {
    const teacherRepo = createTeacherRepo(principal.userId, db);
    const isAssigned = await teacherRepo.isAssignedToStudent(studentId);
    if (!isAssigned) {
      throw new AuthError("Student not found", 404, "NOT_FOUND");
    }
  } else if (principal.role !== "staff_admin") {
    throw new AuthError(`Access denied for role '${principal.role}'`, 403, "FORBIDDEN");
  }

  const [student] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, studentId), eq(users.role, "student"), isNull(users.deletedAt)))
    .limit(1);

  if (!student) {
    throw new AuthError("Student not found", 404, "NOT_FOUND");
  }

  if (principal.role === "staff_admin") {
    // The learner's school comes through their class (self-joined learners have no org of their own).
    const school = await resolveLearnerSchool(student.id, db);
    if (!principal.orgId || school.orgId !== principal.orgId) {
      throw new AuthError("Student not found", 404, "NOT_FOUND");
    }
  }

  return student;
}
