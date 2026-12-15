import { NextResponse } from "next/server";
import { getLlmProvider } from "@gaps/ai";
import { getDb } from "@gaps/db";
import { z } from "zod";
import { errorResponse } from "@/server/api";
import { requireStaffConsole } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import {
  buildCustomTitlesInput,
  estimateLibraryBatch,
  isLibraryGenerationEnabled,
  loadCatalogPlanChapters,
  readLibraryBatchCapInr,
  readMonthlySpendInr,
  runLibraryBatch,
  type LibraryBatchChapterInput,
} from "@/server/intel/library-batch";

export const dynamic = "force-dynamic";

const LibraryBatchRequestSchema = z.object({
  action: z.enum(["estimate", "start"]),
  subject: z.string().max(64).optional(),
  classLevel: z.string().max(16).optional(),
  chapterSlugs: z.array(z.string().min(1).max(120)).max(60).optional(),
  customTitles: z.array(z.string().min(2).max(120)).max(30).optional(),
  gradeBand: z.string().max(16).optional(),
  confirm: z.boolean().optional(),
});

/** GET /api/v1/admin/library: catalog plan chapters, cap, and monthly budget (staff only). */
export async function GET(req: Request) {
  try {
    await requireStaffConsole(req);
    const url = new URL(req.url);
    const subject = url.searchParams.get("subject") ?? undefined;
    const classLevel = url.searchParams.get("class") ?? undefined;
    const db = getDb();
    const chapters = loadCatalogPlanChapters({ subject, classLevel });
    const monthlySpendInr = await readMonthlySpendInr(db);
    const estimate = estimateLibraryBatch(
      chapters.map((r) => ({
        slug: r.slug,
        title: r.title,
        subject: r.subject,
        level: r.level,
        syllabusRef: r.syllabusRef,
      })),
      process.env,
      monthlySpendInr,
    );
    return NextResponse.json(
      {
        capInr: readLibraryBatchCapInr(process.env),
        monthlySpendInr,
        estimate,
        chapters,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST /api/v1/admin/library: dry-run estimate or confirmed background batch run (staff only). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await requireStaffConsole(req);
    const body = LibraryBatchRequestSchema.parse(await req.json().catch(() => null));
    const db = getDb();

    let chapters: readonly LibraryBatchChapterInput[];
    if (body.customTitles && body.customTitles.length > 0) {
      chapters = buildCustomTitlesInput(
        body.customTitles,
        body.gradeBand ?? body.classLevel ?? "7",
        body.subject ?? "how-things-work",
      );
    } else {
      chapters = loadCatalogPlanChapters({
        subject: body.subject,
        classLevel: body.classLevel,
        slugs: body.chapterSlugs,
      }).map((r) => ({
        slug: r.slug,
        title: r.title,
        subject: r.subject,
        level: r.level,
        syllabusRef: r.syllabusRef,
      }));
    }

    const monthlySpendInr = await readMonthlySpendInr(db);
    const estimate = estimateLibraryBatch(chapters, process.env, monthlySpendInr);

    if (body.action === "estimate") {
      return NextResponse.json(
        { dryRun: true, estimate },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!isLibraryGenerationEnabled(process.env)) {
      return NextResponse.json(
        { error: { code: "LIBRARY_GENERATION_DISABLED", message: "library_generation_disabled" } },
        { status: 403 },
      );
    }
    if (!body.confirm) {
      return NextResponse.json(
        { error: { code: "CONFIRM_REQUIRED", message: "confirm_required" } },
        { status: 400 },
      );
    }
    if (estimate.exceedsCap) {
      return NextResponse.json(
        {
          error: {
            code: "BATCH_CAP_EXCEEDED",
            message: `cap_exceeded:${estimate.totalCostInr}>${estimate.capInr}`,
          },
        },
        { status: 400 },
      );
    }
    if (estimate.exceedsMonthlyBudget) {
      return NextResponse.json(
        {
          error: {
            code: "MONTHLY_BUDGET_EXCEEDED",
            message: `monthly_budget_exceeded:${estimate.totalCostInr}>${estimate.monthlyBudgetRemainingInr}`,
          },
        },
        { status: 400 },
      );
    }

    const provider = getLlmProvider(process.env);
    // Run asynchronously in the background (one chapter at a time, resumable)
    void runLibraryBatch(db, {
      chapters,
      dryRun: false,
      confirm: true,
      runner: provider,
      env: process.env,
    }).catch(() => undefined);

    return NextResponse.json(
      { started: true, chapterCount: chapters.length, estimate },
      { status: 202, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
