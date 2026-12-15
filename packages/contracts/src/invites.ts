import { z } from "zod";
import { SIGNUP_MODES } from "./age";

/** Session 10: staff-made sign-up invites (/console/invites). */

export const INVITE_MAX_USES_LIMIT = 500;
export const INVITE_MAX_DAYS = 90;
export const INVITE_BATCH_MAX_COUNT = 200;

export const AdminInviteCreateRequestSchema = z.object({
  label: z.string().trim().min(1).max(80),
  maxUses: z.number().int().min(1).max(INVITE_MAX_USES_LIMIT),
  expiresInDays: z.number().int().min(1).max(INVITE_MAX_DAYS),
});
export type AdminInviteCreateRequest = z.infer<typeof AdminInviteCreateRequestSchema>;

export const AdminInviteBatchCreateRequestSchema = z.object({
  label: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(INVITE_BATCH_MAX_COUNT),
  expiresInDays: z.number().int().min(1).max(INVITE_MAX_DAYS).optional(),
});
export type AdminInviteBatchCreateRequest = z.infer<typeof AdminInviteBatchCreateRequestSchema>;

export const AdminInviteBatchRevokeRequestSchema = z.object({
  label: z.string().trim().min(1).max(80),
});
export type AdminInviteBatchRevokeRequest = z.infer<typeof AdminInviteBatchRevokeRequestSchema>;

export const AdminInviteBatchRevokeResponseSchema = z.object({
  label: z.string(),
  revokedCount: z.number().int().nonnegative(),
});
export type AdminInviteBatchRevokeResponse = z.infer<typeof AdminInviteBatchRevokeResponseSchema>;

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

export const AdminInviteBatchSummarySchema = z.object({
  label: z.string(),
  created: z.number().int().nonnegative(),
  redeemed: z.number().int().nonnegative(),
  expired: z.number().int().nonnegative(),
  revoked: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type AdminInviteBatchSummary = z.infer<typeof AdminInviteBatchSummarySchema>;

export const AdminInviteListResponseSchema = z.object({
  signupMode: z.enum(SIGNUP_MODES),
  defaultExpiryDays: z.number().int().optional(),
  invites: z.array(AdminInviteSchema),
  batches: z.array(AdminInviteBatchSummarySchema).optional(),
});
export type AdminInviteListResponse = z.infer<typeof AdminInviteListResponseSchema>;

/** The code is in this response only; Gaps keeps its hash. */
export const AdminInviteCreateResponseSchema = z.object({
  invite: AdminInviteSchema,
  code: z.string(),
});
export type AdminInviteCreateResponse = z.infer<typeof AdminInviteCreateResponseSchema>;

export const AdminInviteBatchLinkSchema = z.object({
  id: z.string(),
  code: z.string(),
  url: z.string(),
});

export const AdminInviteBatchCreateResponseSchema = z.object({
  label: z.string(),
  expiresAt: z.string(),
  count: z.number().int().positive(),
  links: z.array(AdminInviteBatchLinkSchema),
});
export type AdminInviteBatchCreateResponse = z.infer<typeof AdminInviteBatchCreateResponseSchema>;
