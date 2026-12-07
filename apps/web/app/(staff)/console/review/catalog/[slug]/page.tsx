import { requirePageRole } from "@/server/auth/page-gate";
import { CatalogReviewClient } from "./CatalogReviewClient";

export const dynamic = "force-dynamic";

/** Pilot Console: /console/review/catalog/<slug> — the under-13 review of a catalog topic. */
export default async function ConsoleCatalogReviewPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await requirePageRole(["staff_admin"]);
  const { slug } = await params;
  return <CatalogReviewClient slug={decodeURIComponent(slug)} />;
}
