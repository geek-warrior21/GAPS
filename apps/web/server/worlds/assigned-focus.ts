/**
 * E5 (I6): a teacher's focus concept for an assigned world. It is the world's focus until the
 * learner demonstrates it (demonstrated or retained); after that the usual focus rule applies.
 */
export function assignedFocusFor(
  world: { readonly assignmentId: string | null; readonly assignedFocusConceptId: string | null },
  statusOf: (conceptId: string) => string | undefined,
  ownConceptIds: ReadonlySet<string>,
): string | null {
  const focus = world.assignedFocusConceptId;
  if (!world.assignmentId || !focus || !ownConceptIds.has(focus)) return null;
  const status = statusOf(focus);
  return status === "demonstrated" || status === "retained" ? null : focus;
}

/** Config: the Daily Quest picks assigned worlds first (DAILY_QUEST_ASSIGNED_FIRST, default on). */
export function questAssignedWorldsFirst(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const raw = env.DAILY_QUEST_ASSIGNED_FIRST?.trim().toLowerCase();
  return raw !== "false" && raw !== "0";
}
