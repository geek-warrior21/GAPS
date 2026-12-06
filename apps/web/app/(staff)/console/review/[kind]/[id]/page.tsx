import { notFound } from "next/navigation";
import { CURATED_CONTENT_KINDS, type CuratedContentKind } from "@gaps/contracts/content-review";
import { requirePageRole } from "@/server/auth/page-gate";
import { ReviewDetailClient } from "./ReviewDetailClient";

export const dynamic = "force-dynamic";

/** Pilot Console: one curated entry as a learner sees it, with Approve / Needs changes. */
export default async function ConsoleReviewDetailPage({
  params,
}: {
  params: Promise<{ kind: string; id: string }>;
}) {
  await requirePageRole(["staff_admin"]);
  const { kind, id } = await params;
  if (!(CURATED_CONTENT_KINDS as readonly string[]).includes(kind)) notFound();
  return <ReviewDetailClient kind={kind as CuratedContentKind} id={decodeURIComponent(id)} />;
}
