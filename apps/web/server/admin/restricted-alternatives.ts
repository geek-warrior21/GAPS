import { EXPLORE_RESTRICTED_ENTRIES } from "@gaps/content";
import type {
  RestrictedAlternativesResponse,
  SetRestrictedAlternativeRequest,
} from "@gaps/contracts";
import { generateDomainId } from "../session/engine";
import {
  and,
  auditLog,
  courseTopics,
  courses,
  eq,
  restrictedAlternatives,
  type DbClient,
} from "@gaps/db";
import { AdminConsoleError } from "./console-service";

/**
 * E3.2 (founder decision B2): staff map a restricted topic to a staff-written course, offered first
 * when a learner asks for that topic. Only curated courses and staff catalog topics qualify.
 */
export async function listRestrictedAlternatives(
  db: DbClient,
): Promise<RestrictedAlternativesResponse> {
  const rows = await db
    .select({
      key: restrictedAlternatives.restrictedKey,
      courseId: restrictedAlternatives.courseId,
      title: courses.studentTitle,
      status: courses.status,
    })
    .from(restrictedAlternatives)
    .innerJoin(courses, eq(courses.id, restrictedAlternatives.courseId));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return {
    entries: EXPLORE_RESTRICTED_ENTRIES.map((e) => {
      const row = byKey.get(e.key);
      return {
        restrictedKey: e.key,
        label: e.label,
        course: row ? { id: row.courseId, title: row.title, status: row.status } : null,
      };
    }),
  };
}

export async function setRestrictedAlternative(
  db: DbClient,
  params: SetRestrictedAlternativeRequest & { readonly actorId: string },
  now: Date = new Date(),
): Promise<RestrictedAlternativesResponse> {
  if (!EXPLORE_RESTRICTED_ENTRIES.some((e) => e.key === params.restrictedKey)) {
    throw new AdminConsoleError("Unknown restricted topic.", 404, "RESTRICTED_TOPIC_NOT_FOUND");
  }
  if (params.courseId !== null) {
    const [course] = await db
      .select({ id: courses.id, kind: courses.kind, createdFrom: courseTopics.createdFrom })
      .from(courses)
      .leftJoin(courseTopics, eq(courseTopics.courseId, courses.id))
      .where(and(eq(courses.id, params.courseId)))
      .limit(1);
    if (!course) throw new AdminConsoleError("Course not found.", 404, "COURSE_NOT_FOUND");
    if (course.kind !== "curated" && course.createdFrom !== "catalog") {
      throw new AdminConsoleError(
        "Only a curated course or a staff catalog topic can stand in for a restricted topic.",
        400,
        "COURSE_NOT_STAFF_WRITTEN",
      );
    }
  }
  await db.transaction(async (tx) => {
    if (params.courseId === null) {
      await tx
        .delete(restrictedAlternatives)
        .where(eq(restrictedAlternatives.restrictedKey, params.restrictedKey));
    } else {
      await tx
        .insert(restrictedAlternatives)
        .values({
          restrictedKey: params.restrictedKey,
          courseId: params.courseId,
          updatedBy: params.actorId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: restrictedAlternatives.restrictedKey,
          set: { courseId: params.courseId, updatedBy: params.actorId, updatedAt: now },
        });
    }
    await tx.insert(auditLog).values({
      id: `aud_${generateDomainId("decision")}`,
      actorId: params.actorId,
      action: "staff.restricted_alternative.set",
      targetType: "restricted_topic",
      targetId: params.restrictedKey,
      metadata: { courseId: params.courseId },
      createdAt: now,
    });
  });
  return listRestrictedAlternatives(db);
}
