import type { LearnerLevel } from "@gaps/contracts";

export function pickInitialLevel(
  learnerLevel: LearnerLevel | null,
  cohortGrade: number | null,
): LearnerLevel | null {
  if (learnerLevel) return learnerLevel;
  if (cohortGrade === 6) return "6";
  if (cohortGrade === 7) return "7";
  if (cohortGrade === 8) return "8";
  if (cohortGrade === 9) return "9";
  if (cohortGrade === 10) return "10";
  if (cohortGrade === 11) return "11";
  if (cohortGrade === 12) return "12";
  return null;
}
