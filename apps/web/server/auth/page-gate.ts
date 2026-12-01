import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { type Principal, verifySessionToken } from "./session";

/**
 * Server-side gate for staff and teacher pages: renders 404 unless the signed-in principal has one
 * of the allowed roles (the same check as /console/components; staff TOTP is a follow-up).
 */
export async function requirePageRole(
  roles: readonly ("staff_admin" | "teacher")[],
): Promise<Principal> {
  const token = (await cookies()).get("gaps_session")?.value;
  if (!token) notFound();
  const principal = await verifySessionToken(token);
  if (!principal || !(roles as readonly string[]).includes(principal.role)) notFound();
  return principal;
}
