import { AsyncLocalStorage } from "node:async_hooks";
import { randomInt } from "node:crypto";
import { createRng, type Rng } from "@gaps/domain";

/**
 * Seeded item selection (sim: reproducible runs). Each session has an item seed, drawn when it
 * starts and stored in its counters (`itemSeed`); every draw while choosing an item (template,
 * template seed, bank item, pack item) comes from a packages/domain Rng derived from that seed, the
 * step and the draw's order within the request. Production draws session seeds from crypto; the
 * simulator injects its own seeded stream per learner, so `--seed` reproduces a run exactly.
 */

interface SeedScope {
  readonly seed: number;
  calls: number;
}

const seedSource = new AsyncLocalStorage<() => number>();
const sessionScope = new AsyncLocalStorage<SeedScope>();

/** Runs `fn` with new session seeds drawn from `next` (the simulator: one stream per learner). */
export function withItemSeedSource<T>(next: () => number, fn: () => Promise<T>): Promise<T> {
  return seedSource.run(next, fn);
}

/** A new session's item seed: from the injected stream, else crypto-random. */
export function newSessionItemSeed(): number {
  const source = seedSource.getStore();
  return (source ? source() : randomInt(1, 2 ** 31 - 1)) >>> 0;
}

/** Runs `fn` with item selection seeded by `seed` (one session's request). */
export function withSessionItemSeed<T>(seed: number, fn: () => Promise<T>): Promise<T> {
  return sessionScope.run({ seed: seed >>> 0, calls: 0 }, fn);
}

/** The seed of the session in scope (stored in the session's counters at creation). */
export function currentSessionItemSeed(): number | null {
  return sessionScope.getStore()?.seed ?? null;
}

/** FNV-1a, for sessions created before item seeds were stored. */
export function itemSeedFromSessionId(sessionId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < sessionId.length; i++) {
    h ^= sessionId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The stored item seed in a session's counters, or the legacy fallback. */
export function storedSessionItemSeed(sessionId: string, counters: unknown): number {
  const v = (counters as { itemSeed?: unknown } | null)?.itemSeed;
  return typeof v === "number" && Number.isInteger(v) ? v >>> 0 : itemSeedFromSessionId(sessionId);
}

function mix(a: number, b: number, c: number): number {
  let h = (a ^ Math.imul(b + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) ^ Math.imul(c + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2d);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The Rng for one item choice at `stepSeq`. Inside a session scope it is deterministic in the
 * session seed, the step and how many choices this request already made; outside one (previews,
 * tools) it is crypto-seeded.
 */
export function nextItemRng(stepSeq: number): Rng {
  const scope = sessionScope.getStore();
  if (!scope) return createRng(randomInt(1, 2 ** 31 - 1));
  const rng = createRng(mix(scope.seed, stepSeq, scope.calls));
  scope.calls += 1;
  return rng;
}
