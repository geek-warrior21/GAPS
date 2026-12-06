import { z } from "zod";
import { SIGNUP_MODES } from "./age";

/** Session 10: staff-made sign-up invites (/console/invites). */

export const INVITE_MAX_USES_LIMIT = 500;
export const INVITE_MAX_DAYS = 90;

export const AdminInviteCreateRequestSchema = z.object({
  label: z.string().trim().min(1).max(80),
  maxUses: z.number().int().min(1).max(INVITE_MAX_USES_LIMIT),
  expiresInDays: z.number().int().min(1).max(INVITE_MAX_DAYS),
});
export type AdminInviteCreateRequest = z.infer<typeof AdminInviteCreateRequestSchema>;

export const INVITE_STATUSES = ["active", "used_up", "expired", "revoked"] as const;

export const AdminInviteSchema = z.object({
  id: z.string(),
  label: z.string(),
  codeHint: z.string(),
  maxUses: z.number().int(),
  usedCount: z.number().int(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
  status: z.enum(INVITE_STATUSES),
});
export type AdminInvite = z.infer<typeof AdminInviteSchema>;

export const AdminInviteListResponseSchema = z.object({
  signupMode: z.enum(SIGNUP_MODES),
  invites: z.array(AdminInviteSchema),
});
export type AdminInviteListResponse = z.infer<typeof AdminInviteListResponseSchema>;

/** The code is in this response only; Gaps keeps its hash. */
export const AdminInviteCreateResponseSchema = z.object({
  invite: AdminInviteSchema,
  code: z.string(),
});
export type AdminInviteCreateResponse = z.infer<typeof AdminInviteCreateResponseSchema>;
