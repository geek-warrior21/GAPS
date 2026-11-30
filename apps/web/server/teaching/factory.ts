import type { TeachingDecisionEngine } from "./types";
import { AuthoredTeachingDecisionEngine } from "./authored-engine";

export function getTeachingDecisionEngine(options?: {
  preferLlm?: boolean;
}): TeachingDecisionEngine {
  void options;
  return new AuthoredTeachingDecisionEngine();
}
