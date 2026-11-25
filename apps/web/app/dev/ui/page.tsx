import { notFound } from "next/navigation";
import { isProductionRuntime } from "@/server/runtime-policy";
import { DevUiPreviewClient } from "./DevUiPreviewClient";

// Always resolved at runtime on the server so production reliably returns 404.
export const dynamic = "force-dynamic";

/**
 * Developer-only UI component catalogue preview (/dev/ui).
 * Returns 404 whenever NODE_ENV is production.
 */
export default function DevUiPage() {
  if (isProductionRuntime()) {
    notFound();
  }
  return <DevUiPreviewClient />;
}
