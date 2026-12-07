import { z } from "zod";

/**
 * Class join (SPEC "Class join amendment"). An invite code lets a learner who signed up with email
 * or Google join a class; it is separate from the class's login code (`join_code`), which
 * provisioned learners use with their username and PIN.
 */

/** No I, O, 0 or 1, so a code read aloud or from a board is never ambiguous. */
export const CLASS_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CLASS_CODE_LENGTH = 6;
export const CLASS_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

export const ClassMembershipSourceSchema = z.enum(["provisioned", "self_join"]);
export type ClassMembershipSource = z.infer<typeof ClassMembershipSourceSchema>;

export const ClassMembershipEndReasonSchema = z.enum(["left", "removed", "class_deleted"]);
export type ClassMembershipEndReason = z.infer<typeof ClassMembershipEndReasonSchema>;

/**
 * What a learner types. Upper-cased and trimmed here; any other shape still reaches the lookup,
 * which answers CLASS_NOT_FOUND, so a malformed code gets the same answer as an unknown one.
 */
export const ClassCodeRequestSchema = z
  .object({
    code: z
      .string()
      .max(32)
      .transform((v) => v.replace(/\s+/g, "").toUpperCase()),
  })
  .strict();
export type ClassCodeRequest = z.infer<typeof ClassCodeRequestSchema>;

export const ClassLookupResponseSchema = z
  .object({
    className: z.string(),
    schoolName: z.string(),
    grade: z.number().int(),
  })
  .strict();
export type ClassLookupResponse = z.infer<typeof ClassLookupResponseSchema>;

export const ClassJoinResponseSchema = z
  .object({
    class: z
      .object({
        name: z.string(),
        schoolName: z.string(),
        grade: z.number().int(),
      })
      .strict(),
  })
  .strict();
export type ClassJoinResponse = z.infer<typeof ClassJoinResponseSchema>;

/** `GET /me` `class`: the learner's active class, if any. */
export const MeClassSchema = z
  .object({
    name: z.string(),
    schoolName: z.string(),
    canLeave: z.boolean(),
  })
  .strict();
export type MeClass = z.infer<typeof MeClassSchema>;

export const ClassInviteResponseSchema = z
  .object({
    inviteCode: z.string().nullable(),
    joinUrl: z.string().nullable(),
    enabled: z.boolean(),
    memberCount: z.number().int().nonnegative(),
    max: z.number().int().positive(),
    rotatedAt: z.string().nullable(),
  })
  .strict();
export type ClassInviteResponse = z.infer<typeof ClassInviteResponseSchema>;

export const AdminCohortListItemSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    grade: z.number().int(),
    memberCount: z.number().int().nonnegative(),
    selfJoinEnabled: z.boolean(),
  })
  .strict();
export const AdminCohortListResponseSchema = z
  .object({ cohorts: z.array(AdminCohortListItemSchema) })
  .strict();
export type AdminCohortListResponse = z.infer<typeof AdminCohortListResponseSchema>;

export const ClassInviteActionSchema = z.enum(["enable", "disable", "rotate"]);
export type ClassInviteAction = z.infer<typeof ClassInviteActionSchema>;

export const ClassInviteActionRequestSchema = z
  .object({ action: ClassInviteActionSchema })
  .strict();
export type ClassInviteActionRequest = z.infer<typeof ClassInviteActionRequestSchema>;

/**
 * Session 16 (A1): a class's settings a teacher can change. under13TypedTopics: learners who are,
 * or may be, under 13 may type topics that Gaps generates (default off: they get the reviewed
 * catalog and their teacher's assignments).
 */
export const ClassSettingsSchema = z.object({ under13TypedTopics: z.boolean() }).strict();
export type ClassSettings = z.infer<typeof ClassSettingsSchema>;

/** Error codes the class-join endpoints return. */
export const CLASS_JOIN_ERROR_CODES = [
  "CLASS_NOT_FOUND",
  "CLASS_FULL",
  "ALREADY_IN_CLASS",
  "NOT_SELF_JOINED",
  "NOT_SELF_SIGNUP",
  "RATE_LIMITED",
] as const;
export type ClassJoinErrorCode = (typeof CLASS_JOIN_ERROR_CODES)[number];

// ---------------------------------------------------------------------------------------------
// E5 (founder decision I6): teachers assign worlds and focus concepts to their class.
// ---------------------------------------------------------------------------------------------

export const AssignableCourseDtoSchema = z.object({
  courseId: z.string(),
  title: z.string(),
  icon: z.string(),
  /** Generated from the staff title list: the picker shows the AI-made label (Session 3). */
  aiMade: z.boolean(),
  concepts: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      /** Too few questions to be demonstrated yet: learners practise it and move on (Session 8). */
      needsMoreQuestions: z.boolean(),
    }),
  ),
});
export type AssignableCourseDto = z.infer<typeof AssignableCourseDtoSchema>;

export const ClassAssignmentLearnerDtoSchema = z.object({
  studentId: z.string(),
  displayName: z.string(),
  demonstrated: z.number().int().nonnegative(),
  /** null when the assignment has no focus concept. */
  focusDemonstrated: z.boolean().nullable(),
  lastOpenedAt: z.string().nullable(),
});

export const ClassAssignmentDtoSchema = z.object({
  id: z.string(),
  courseId: z.string(),
  title: z.string(),
  icon: z.string(),
  focusConcept: z.object({ id: z.string(), title: z.string() }).nullable(),
  assignedAt: z.string(),
  totalConcepts: z.number().int().nonnegative(),
  learners: z.array(ClassAssignmentLearnerDtoSchema),
});
export type ClassAssignmentDto = z.infer<typeof ClassAssignmentDtoSchema>;

export const ClassAssignmentsResponseSchema = z.object({
  assignments: z.array(ClassAssignmentDtoSchema),
  assignable: z.array(AssignableCourseDtoSchema),
});
export type ClassAssignmentsResponse = z.infer<typeof ClassAssignmentsResponseSchema>;

export const AssignWorldRequestSchema = z.object({
  courseId: z.string().trim().min(1).max(100),
  focusConceptId: z.string().trim().min(1).max(100).nullable().optional(),
});
export type AssignWorldRequest = z.infer<typeof AssignWorldRequestSchema>;
