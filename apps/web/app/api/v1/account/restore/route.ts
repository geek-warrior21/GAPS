import { NextResponse } from "next/server";
import { restoreAccount } from "@/server/account/deletion";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

/** G3 (E4.3): restores an account during its 72-hour cool-down (class membership is not restored). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"], { allowDeletionPending: true });
    await restoreAccount(principal.userId);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
