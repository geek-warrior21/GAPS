import { NextResponse } from "next/server";
import { AssignWorldRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { assignWorldToClass, getClassAssignments } from "@/server/classes/assignments";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

type Params = { params: Promise<{ id: string }> };

/** E5: the class's assigned worlds with progress, and the courses the teacher can assign. */
export async function GET(req: Request, { params }: Params) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    return NextResponse.json(await getClassAssignments(principal, (await params).id));
  } catch (err) {
    return errorResponse(err);
  }
}

/** E5: assign a world (and an optional focus concept) to every learner in the class. */
export async function POST(req: Request, { params }: Params) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const body = AssignWorldRequestSchema.parse(await req.json().catch(() => null));
    const assignment = await assignWorldToClass(principal, (await params).id, body);
    return NextResponse.json({ assignment }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
