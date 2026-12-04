import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";

export type IntelIdPrefix =
  "job" | "pln" | "pck" | "pki" | "pkx" | "pkm" | "dsp" | "aud" | "flg" | "pte";

/** Generates a prefixed Crockford Base32 ULID for intel entities. */
export function makeIntelId(prefix: IntelIdPrefix): string {
  return `${prefix}_${makeUlid(Date.now(), cryptoRng)}`;
}
