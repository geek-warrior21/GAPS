import { NextResponse } from "next/server";
import {
  ClassCodeRequestSchema,
  ClassInviteActionRequestSchema,
  ClassInviteResponseSchema,
  ClassJoinResponseSchema,
  ClassLookupResponseSchema,
  ClassSettingsSchema,
} from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal, requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { assertClassCodeTriesLeft, recordFailedClassCode } from "@/server/auth/rate-limit";
import { AuthError } from "@/server/auth/service";
import type { Principal } from "@/server/auth/session";
import { log } from "@/server/log";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";
import {
  ClassJoinError,
  getClassInvite,
  getClassSettings,
  joinClass,
  lookupClass,
  manageClassInvite,
  removeFromClass,
  updateClassSettings,
} from "./membership";

/**
 * Route bodies for the class-join endpoints. The code a learner typed is never logged: only the
 * outcome is. Lookup and join share the class-code limiter, and only codes that find no class
 * count against it.
 */
export async function handleClassCodeRequest(
  req: Request,
  kind: "lookup" | "join",
): Promise<Response> {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    assertClassCodeTriesLeft(principal.userId, req);
    const { code } = ClassCodeRequestSchema.parse(await req.json().catch(() => null));
    try {
      if (kind === "lookup") {
        const result = ClassLookupResponseSchema.parse(await lookupClass(principal.userId, code));
        log.info("classes.lookup", { outcome: "found" });
        return NextResponse.json(result);
      }
      const result = ClassJoinResponseSchema.parse(await joinClass(principal.userId, code));
      log.info("classes.join", { outcome: "joined" });
      return NextResponse.json(result);
    } catch (err) {
      if (err instanceof ClassJoinError) {
        if (err.code === "CLASS_NOT_FOUND") recordFailedClassCode(principal.userId, req);
        log.info(`classes.${kind}`, { outcome: err.code.toLowerCase() });
      }
      throw err;
    }
  } catch (err) {
    return errorResponse(err);
  }
}

type Audience = "teacher" | "staff";

async function requireAudience(req: Request, audience: Audience): Promise<Principal> {
  if (audience === "teacher" && !isSchoolFeaturesEnabled()) {
    throw new AuthError("Not found", 404, "NOT_FOUND");
  }
  return audience === "staff"
    ? requireStaffConsole(req)
    : requirePrincipal(req, ["teacher", "staff_admin"]);
}

export async function handleGetInvite(
  req: Request,
  cohortId: string,
  audience: Audience,
): Promise<Response> {
  try {
    const principal = await requireAudience(req, audience);
    const result = await getClassInvite(principal, cohortId, getDb());
    return NextResponse.json(ClassInviteResponseSchema.parse(result));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function handlePostInvite(
  req: Request,
  cohortId: string,
  audience: Audience,
): Promise<Response> {
  try {
    assertSameOrigin(req);
    const principal = await requireAudience(req, audience);
    const { action } = ClassInviteActionRequestSchema.parse(await req.json().catch(() => null));
    const result = await manageClassInvite(principal, cohortId, action, getDb());
    log.info("classes.invite", { action });
    return NextResponse.json(ClassInviteResponseSchema.parse(result));
  } catch (err) {
    return errorResponse(err);
  }
}

/** Session 16 (A1): GET the class settings a teacher can change. */
export async function handleGetClassSettings(
  req: Request,
  cohortId: string,
  audience: Audience,
): Promise<Response> {
  try {
    const principal = await requireAudience(req, audience);
    const result = await getClassSettings(principal, cohortId, getDb());
    return NextResponse.json(ClassSettingsSchema.parse(result), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST { under13TypedTopics }: change them (audit-logged). */
export async function handlePostClassSettings(
  req: Request,
  cohortId: string,
  audience: Audience,
): Promise<Response> {
  try {
    assertSameOrigin(req);
    const principal = await requireAudience(req, audience);
    const settings = ClassSettingsSchema.parse(await req.json().catch(() => null));
    const result = await updateClassSettings(principal, cohortId, settings, getDb());
    log.info("classes.settings", { under13TypedTopics: result.under13TypedTopics });
    return NextResponse.json(ClassSettingsSchema.parse(result));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function handleRemoveStudent(
  req: Request,
  cohortId: string,
  studentId: string,
  audience: Audience,
): Promise<Response> {
  try {
    assertSameOrigin(req);
    const principal = await requireAudience(req, audience);
    await removeFromClass(principal, cohortId, studentId, getDb());
    log.info("classes.remove", { outcome: "removed" });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
