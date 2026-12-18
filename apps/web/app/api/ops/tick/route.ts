import { NextResponse } from "next/server";
import { clientAddress } from "@/server/auth/rate-limit";
import { recordErrorBackground } from "@/server/errors/recorder";
import { log } from "@/server/log";
import { runTick } from "@/server/ops/tick";
import { isTickAuthorized, pingHealthcheck, tickLimiter } from "@/server/ops/tick-auth";

export const dynamic = "force-dynamic";
// The tick works for up to 50 seconds.
export const maxDuration = 60;

/** Session 10: hPanel cron runs Gaps' background work here every 5 minutes (docs/DEPLOY.md). */
export async function POST(req: Request): Promise<NextResponse> {
  const limited = tickLimiter.hit(clientAddress(req));
  if (!limited.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Too many requests" } },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } },
    );
  }
  if (!isTickAuthorized(req)) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
      { status: 401 },
    );
  }
  try {
    const result = await runTick();
    await pingHealthcheck(process.env.HEALTHCHECK_TICK_URL, "tick");
    return NextResponse.json(result);
  } catch (err) {
    log.error("ops.tick.failed", { error: err instanceof Error ? err.message : String(err) });
    recordErrorBackground({
      source: "server",
      error: err,
      route: "/api/ops/tick",
      method: "POST",
      statusCode: 500,
      role: "staff",
    });
    return NextResponse.json(
      { error: { code: "TICK_FAILED", message: "Tick failed" } },
      { status: 500 },
    );
  }
}
