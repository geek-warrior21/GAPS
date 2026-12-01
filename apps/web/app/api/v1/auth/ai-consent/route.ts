import { NextResponse } from "next/server";
import { AiConsentToggleRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requireCoreConsent, requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { dismissSelfLearnerAiNoticeV2, setSelfLearnerAiConsent } from "@/server/auth/welcome";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    requireCoreConsent(principal);
    const body: unknown = await req.json().catch(() => null);
    const parsed = AiConsentToggleRequestSchema.parse(body);
    const status =
      parsed.dismissUpgrade && !parsed.enabled
        ? await dismissSelfLearnerAiNoticeV2(principal.userId)
        : await setSelfLearnerAiConsent(principal.userId, parsed.enabled);
    return NextResponse.json({
      enabled: status.ai.consentMethod === "self_online",
      status,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
