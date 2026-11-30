import { createRng, makeUlid } from "@gaps/domain";

/** Generates a prefixed Crockford Base32 ULID for intel entities (`job_`, `pln_`). */
export function makeIntelId(prefix: "job" | "pln"): string {
  const rng = createRng(Math.floor(Math.random() * 2147483647));
  return `${prefix}_${makeUlid(Date.now(), rng)}`;
}
