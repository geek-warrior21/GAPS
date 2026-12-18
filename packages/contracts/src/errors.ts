import { z } from "zod";

export const ErrorSourceSchema = z.enum(["server", "client"]);
export type ErrorSource = z.infer<typeof ErrorSourceSchema>;

export const ErrorGroupStatusSchema = z.enum(["open", "resolved", "ignored"]);
export type ErrorGroupStatus = z.infer<typeof ErrorGroupStatusSchema>;

export const ErrorRoleSchema = z.enum(["learner", "staff", "signed_out"]);
export type ErrorRole = z.infer<typeof ErrorRoleSchema>;

/** Client error report payload accepted by POST /api/v1/client-errors (16 KB request cap). */
export const ClientErrorReportSchema = z.object({
  name: z.string().trim().min(1).max(120).default("Error"),
  message: z.string().trim().min(1).max(2000),
  stack: z.string().max(12_000).optional(),
  route: z.string().trim().max(300).optional(),
  appVersion: z.string().trim().max(64).optional(),
  filename: z.string().trim().max(500).optional(),
  kind: z.enum(["window_error", "unhandled_rejection", "react_boundary", "test"]).optional(),
});
export type ClientErrorReport = z.infer<typeof ClientErrorReportSchema>;

export const ErrorGroupSummarySchema = z.object({
  id: z.string(),
  fingerprint: z.string(),
  source: ErrorSourceSchema,
  name: z.string(),
  message: z.string(),
  firstSeen: z.string().datetime(),
  lastSeen: z.string().datetime(),
  count: z.number().int().min(1),
  firstAppVersion: z.string(),
  lastAppVersion: z.string(),
  appVersions: z.array(z.string()),
  topRoute: z.string(),
  status: ErrorGroupStatusSchema,
  reopenedAt: z.string().datetime().nullable(),
  resolvedAt: z.string().datetime().nullable(),
});
export type ErrorGroupSummary = z.infer<typeof ErrorGroupSummarySchema>;

export const ErrorEventSummarySchema = z.object({
  id: z.string(),
  occurredAt: z.string().datetime(),
  route: z.string(),
  method: z.string().nullable(),
  statusCode: z.number().int().nullable(),
  appVersion: z.string(),
  role: ErrorRoleSchema,
  browserFamily: z.string(),
  osFamily: z.string(),
});
export type ErrorEventSummary = z.infer<typeof ErrorEventSummarySchema>;

export const AdminErrorGroupsResponseSchema = z.object({
  currentAppVersion: z.string(),
  availableVersions: z.array(z.string()),
  groups: z.array(ErrorGroupSummarySchema),
});
export type AdminErrorGroupsResponse = z.infer<typeof AdminErrorGroupsResponseSchema>;

export const AdminErrorGroupDetailResponseSchema = z.object({
  group: ErrorGroupSummarySchema,
  sampleStack: z.string(),
  events: z.array(ErrorEventSummarySchema),
});
export type AdminErrorGroupDetailResponse = z.infer<typeof AdminErrorGroupDetailResponseSchema>;

export const AdminErrorStatusUpdateSchema = z.object({
  status: ErrorGroupStatusSchema,
});
export type AdminErrorStatusUpdate = z.infer<typeof AdminErrorStatusUpdateSchema>;

export const AdminTestErrorResponseSchema = z.object({
  ok: z.literal(true),
  groupId: z.string().nullable(),
});
export type AdminTestErrorResponse = z.infer<typeof AdminTestErrorResponseSchema>;
