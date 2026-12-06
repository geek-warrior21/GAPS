import { z } from "zod";

// Session 12: staff-only contracts for /console/staff (authenticator resets). A subpath
// (@gaps/contracts/staff-admin), not re-exported from the index, so student routes do not bundle it.

export const STAFF_AUTHENTICATOR_STATES = ["enrolled", "pending", "none"] as const;

export const StaffMemberSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  email: z.string().nullable(),
  role: z.enum(["teacher", "staff_admin"]),
  /** enrolled: signs in with codes; pending: next sign-in shows a key; none: not used (teachers). */
  authenticator: z.enum(STAFF_AUTHENTICATOR_STATES),
  isSelf: z.boolean(),
  /** Session 13: false when a staff admin disabled the account (no sign-in; history kept). */
  active: z.boolean(),
});
export type StaffMember = z.infer<typeof StaffMemberSchema>;

export const StaffListResponseSchema = z.object({ staff: z.array(StaffMemberSchema) });
export type StaffListResponse = z.infer<typeof StaffListResponseSchema>;

export const StaffTotpResetResponseSchema = z.object({
  member: StaffMemberSchema,
  sessionsRevoked: z.number().int().min(0),
});
export type StaffTotpResetResponse = z.infer<typeof StaffTotpResetResponseSchema>;

// Session 13: disable and re-enable a staff account.
export const StaffStatusRequestSchema = z
  .object({ status: z.enum(["active", "disabled"]) })
  .strict();
export type StaffStatusRequest = z.infer<typeof StaffStatusRequestSchema>;

export const StaffStatusResponseSchema = z.object({
  member: StaffMemberSchema,
  sessionsRevoked: z.number().int().min(0),
});
export type StaffStatusResponse = z.infer<typeof StaffStatusResponseSchema>;
