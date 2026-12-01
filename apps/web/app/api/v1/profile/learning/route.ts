import { NextResponse } from "next/server";
import {
  INTEREST_IDS,
  INTEREST_OPTIONS,
  LearnerPrefsResponseSchema,
  UpdateLearnerPrefsRequestSchema,
  type InterestId,
  type ReadingLevel,
} from "@gaps/contracts";
import { eq, getDb, learnerPrefs } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";

const VALID_INTEREST_SET = new Set<string>(INTEREST_IDS);

function normalizeReadingLevel(raw: string | null | undefined): ReadingLevel {
  return raw === "simpler" || raw === "simple" ? "simpler" : "standard";
}

function normalizeInterests(raw: readonly string[] | null | undefined): InterestId[] {
  if (!raw) return [];
  const seen = new Set<InterestId>();
  const out: InterestId[] = [];
  for (const item of raw) {
    if (VALID_INTEREST_SET.has(item)) {
      const id = item as InterestId;
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
        if (out.length >= 3) break;
      }
    }
  }
  return out;
}

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, ["student"]);
    const db = getDb();

    const [row] = await db
      .select()
      .from(learnerPrefs)
      .where(eq(learnerPrefs.studentId, principal.userId))
      .limit(1);

    return NextResponse.json(
      LearnerPrefsResponseSchema.parse({
        interests: normalizeInterests(row?.interests),
        readingLevel: normalizeReadingLevel(row?.readingLevel),
        interestOptions: [...INTEREST_OPTIONS],
      }),
    );
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    const body: unknown = await req.json().catch(() => null);
    const parsed = UpdateLearnerPrefsRequestSchema.parse(body);

    const db = getDb();
    const now = new Date();
    await db
      .insert(learnerPrefs)
      .values({
        studentId: principal.userId,
        interests: [...parsed.interests],
        readingLevel: parsed.readingLevel,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: learnerPrefs.studentId,
        set: {
          interests: [...parsed.interests],
          readingLevel: parsed.readingLevel,
          updatedAt: now,
        },
      });

    return NextResponse.json(
      LearnerPrefsResponseSchema.parse({
        interests: parsed.interests,
        readingLevel: parsed.readingLevel,
        interestOptions: [...INTEREST_OPTIONS],
      }),
    );
  } catch (err) {
    return errorResponse(err);
  }
}
