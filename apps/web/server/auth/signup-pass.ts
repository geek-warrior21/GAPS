import { createHash, randomInt } from "node:crypto";
import {
  CLASS_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  normalizeSignupCode,
  type SignupMode,
} from "@gaps/contracts";
import {
  and,
  auditLog,
  cohorts,
  eq,
  gt,
  isNull,
  lt,
  signupInvites,
  sql,
  type DbClient,
} from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { SERVER_ERRORS } from "../server-errors";
import { cryptoRng } from "./learner";
import { AuthError } from "./service";

/**
 * Session 10: invite-only sign-up for the pilot. SIGNUP_MODE=invite (the production default)
 * means a new account, by email or Google, needs a staff invite code with uses left and not
 * expired or revoked, or the code of a class that has joining on. SIGNUP_MODE=open: anyone.
 * Unknown values fail closed to invite.
 */
export function readSignupMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SignupMode {
  const raw = env.SIGNUP_MODE?.trim().toLowerCase();
  if (raw === "open") return "open";
  if (raw === "invite") return "invite";
  if (!raw) return env.NODE_ENV === "production" ? "invite" : "open";
  return "invite";
}

export function hashInviteCode(code: string): string {
  return createHash("sha256").update(normalizeSignupCode(code)).digest("hex");
}

/** Default invite expiry in days (INVITE_EXPIRY_DAYS, default 30, range 1..90). */
export function readInviteExpiryDays(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const n = Number.parseInt(env.INVITE_EXPIRY_DAYS?.trim() ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return 30;
  return Math.min(n, 90);
}

/** Optional minimum age (PILOT_MIN_AGE): unset/empty = no minimum; positive int clamps 1..18. */
export function readPilotMinAge(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number | null {
  const trimmed = env.PILOT_MIN_AGE?.trim() ?? "";
  if (!trimmed) return null;
  const n = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(n, 18);
}

/** A fresh invite code (10 characters, ~50 bits); shown to staff once, stored as its hash. */
export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < INVITE_CODE_LENGTH; i += 1) {
    code += CLASS_CODE_ALPHABET[randomInt(CLASS_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Pilot batch single-use invite token: 26 characters from the 32-character alphabet
 * (26 × 5 = 130 bits of cryptographic entropy, ≥128 bits). Never logged in full.
 */
export const PILOT_INVITE_CODE_LENGTH = 26;

export function generatePilotInviteCode(): string {
  let code = "";
  for (let i = 0; i < PILOT_INVITE_CODE_LENGTH; i += 1) {
    code += CLASS_CODE_ALPHABET[randomInt(CLASS_CODE_ALPHABET.length)];
  }
  return code;
}

/** For display: ABCDE-FGHJK. */
export function formatInviteCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

export type SignupPass =
  | { readonly kind: "open" }
  | { readonly kind: "invite"; readonly inviteId: string }
  | { readonly kind: "class"; readonly cohortId: string };

const inviteNeeded = () => new AuthError(SERVER_ERRORS.inviteCodeNeeded, 403, "INVITE_REQUIRED");

async function findOpenClass(db: DbClient, code: string): Promise<string | null> {
  const [row] = await db
    .select({ id: cohorts.id })
    .from(cohorts)
    .where(and(eq(cohorts.inviteCode, code), eq(cohorts.selfJoinEnabled, true)))
    .limit(1);
  return row?.id ?? null;
}

function usableInvite(codeHash: string, now: Date) {
  return and(
    eq(signupInvites.codeHash, codeHash),
    isNull(signupInvites.revokedAt),
    gt(signupInvites.expiresAt, now),
    lt(signupInvites.usedCount, signupInvites.maxUses),
  );
}

/**
 * Checks a code without using it up (Google sign-up checks before leaving for Google, so a
 * learner without a code is told at once). Throws 403 INVITE_REQUIRED.
 */
export async function checkSignupPass(
  db: DbClient,
  rawCode: string | undefined,
  now: Date,
  mode: SignupMode = readSignupMode(),
): Promise<SignupPass> {
  if (mode === "open") return { kind: "open" };
  const code = normalizeSignupCode(rawCode ?? "");
  if (!code) throw inviteNeeded();
  const classId = await findOpenClass(db, code);
  if (classId) return { kind: "class", cohortId: classId };
  const [invite] = await db
    .select({ id: signupInvites.id })
    .from(signupInvites)
    .where(usableInvite(hashInviteCode(code), now))
    .limit(1);
  if (invite) return { kind: "invite", inviteId: invite.id };
  throw inviteNeeded();
}

/**
 * Uses the code inside the transaction that creates the account: one use is taken with a single
 * conditional UPDATE, so two sign-ups racing for an invite's last use cannot both have it, and a
 * failed sign-up gives the use back (the transaction rolls back). Throws 403 INVITE_REQUIRED.
 */
export async function consumeSignupPass(
  tx: DbClient,
  rawCode: string | undefined,
  now: Date,
  mode: SignupMode = readSignupMode(),
): Promise<SignupPass> {
  if (mode === "open") return { kind: "open" };
  const code = normalizeSignupCode(rawCode ?? "");
  if (!code) throw inviteNeeded();
  const classId = await findOpenClass(tx, code);
  if (classId) return { kind: "class", cohortId: classId };
  const [used] = await tx
    .update(signupInvites)
    .set({ usedCount: sql`${signupInvites.usedCount} + 1` })
    .where(usableInvite(hashInviteCode(code), now))
    .returning({ id: signupInvites.id });
  if (used) return { kind: "invite", inviteId: used.id };
  throw inviteNeeded();
}

/** Audit row linking the new account to the pass it used (no code, only ids). */
export async function recordSignupPass(
  tx: DbClient,
  userId: string,
  pass: SignupPass,
  now: Date,
): Promise<void> {
  if (pass.kind === "open") return;
  await tx.insert(auditLog).values({
    id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
    actorId: userId,
    action: pass.kind === "invite" ? "signup_invite_used" : "signup_class_code_used",
    targetType: pass.kind === "invite" ? "signup_invite" : "cohort",
    targetId: pass.kind === "invite" ? pass.inviteId : pass.cohortId,
    metadata: {},
    createdAt: now,
  });
}
