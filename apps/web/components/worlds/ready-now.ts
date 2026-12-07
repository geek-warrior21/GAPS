import type { CatalogOffer } from "@gaps/contracts";

/** Asks Gaps for "Ready now" offers for a typed topic; none on any failure. */
export async function fetchReadyNowOffers(text: string): Promise<CatalogOffer[]> {
  try {
    const res = await fetch(`/api/v1/catalog/match?q=${encodeURIComponent(text)}`);
    if (!res.ok) return [];
    const json = (await res.json()) as { matches?: CatalogOffer[] };
    return json.matches ?? [];
  } catch {
    return [];
  }
}
