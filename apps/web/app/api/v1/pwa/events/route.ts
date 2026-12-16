import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, pwaEvents } from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { errorResponse } from "@/server/api";
import { cryptoRng } from "@/server/auth/learner";
import { assertSameOrigin } from "@/server/auth/origin";

export const dynamic = "force-dynamic";

const CreatePwaEventSchema = z.object({
  eventType: z.enum(["prompt_shown", "prompt_accepted", "prompt_dismissed", "app_installed"]),
  platform: z.enum(["chrome", "ios", "in_app", "other"]).default("other"),
});

/** POST /api/v1/pwa/events: anonymous PWA install funnel event (zero PII). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const input = CreatePwaEventSchema.parse(await req.json().catch(() => null));
    const now = new Date();
    const id = `pwa_${makeUlid(now.getTime(), cryptoRng)}`;
    await getDb().insert(pwaEvents).values({
      id,
      eventType: input.eventType,
      platform: input.platform,
      createdAt: now,
    });
    return NextResponse.json(
      { ok: true },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
