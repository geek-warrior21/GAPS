import { notFound } from "next/navigation";
import { isSchoolFeaturesEnabled } from "@/server/runtime-policy";
import { JoinClassClient } from "./JoinClassClient";

export const dynamic = "force-dynamic";

/**
 * /join/<code>: the teacher's invite link. Parked behind SCHOOL_FEATURES_ENABLED.
 */
export default async function JoinClassPage({ params }: { params: Promise<{ code: string }> }) {
  if (!isSchoolFeaturesEnabled()) notFound();
  const { code } = await params;
  return <JoinClassClient rawCode={code} />;
}
