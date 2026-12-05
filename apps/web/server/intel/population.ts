import { and, eq, isNull, sql, users } from "@gaps/db";
import type { SQL } from "drizzle-orm";
import { learnerCohortIdColumn } from "@/server/classes/school";

/** A go-live population: one cohort, or learners without a class (`individual_intel_mode`). */
export type GatePopulation = { readonly cohortId: string } | { readonly individuals: true };

/** Filters learners (joined with their active class membership) to a population. */
export function populationWhere(p: GatePopulation): SQL {
  return "cohortId" in p
    ? sql`${learnerCohortIdColumn} = ${p.cohortId}`
    : and(isNull(sql`${learnerCohortIdColumn}`), eq(users.role, "student"))!;
}
