import { createHash } from "node:crypto";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";

export type IntelIdPrefix =
  "job" | "pln" | "pck" | "pki" | "pkx" | "pkm" | "dsp" | "aud" | "flg" | "pte";

/** Generates a prefixed Crockford Base32 ULID for intel entities. */
export function makeIntelId(prefix: IntelIdPrefix): string {
  return `${prefix}_${makeUlid(Date.now(), cryptoRng)}`;
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Session 15: ids derived from a seed (a catalog topic's slug and content hash), so the same catalog
 * file gets the same ids in every database and a changed file gets new ones. ULID-shaped: 26
 * Crockford characters, the first 0–7.
 */
export function seededIntelIds(seed: string): (prefix: IntelIdPrefix) => string {
  let n = 0;
  return (prefix) => {
    const digest = createHash("sha256").update(`${seed}:${prefix}:${n++}`).digest();
    let body = "";
    for (let i = 0; i < 26; i++) body += CROCKFORD[digest[i]! % 32];
    return `${prefix}_${CROCKFORD[digest[26]! % 8]}${body.slice(1)}`;
  };
}
