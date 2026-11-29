import type { LLMProvider } from "@gaps/ai";
import { getDb, type DbClient } from "@gaps/db";
import {
  checkStaffAiPermission,
  checkStudentAiPermission,
  createModelCaller,
  type ModelCaller,
} from "../ai/gateway";

export interface DynamicAiAccessOptions {
  readonly studentId?: string;
  readonly db?: DbClient;
  readonly provider?: LLMProvider;
}

/**
 * Resolves a ModelCaller through the AI gateway for dynamic curriculum calls.
 * Never allows a student model call unless checkStudentAiPermission succeeds.
 */
export async function resolveDynamicModelCaller(
  options: DynamicAiAccessOptions = {},
): Promise<ModelCaller | null> {
  if (options.studentId) {
    const db = options.db ?? getDb();
    const permission = await checkStudentAiPermission(options.studentId, db);
    if (!permission.allowed) return null;
    return createModelCaller({ db, studentId: options.studentId, provider: options.provider });
  }

  if (options.provider && !options.db) {
    if (options.provider.name === "disabled") return null;
    return {
      providerName: options.provider.name,
      model: options.provider.name,
      generate: (req) => options.provider!.generate(req),
      moderate: (text) => options.provider!.moderate(text),
      isFlagged: async (text) => {
        const res = await options.provider!.moderate(text);
        return res.ok && res.flagged === true;
      },
    };
  }

  const db = options.db ?? getDb();
  const allowed = await checkStaffAiPermission(db);
  if (!allowed) return null;
  return createModelCaller({ db, provider: options.provider });
}
