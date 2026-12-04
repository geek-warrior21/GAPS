import {
  readAiEnv,
  readIsoquantEnv,
  resolveGroqBaseUrl,
  resolveGroqModelForPurpose,
  resolveOpenAiBaseUrl,
  resolveOpenAiModelForPurpose,
} from "./env";
import { DisabledProvider } from "./providers/disabled";
import { GroqProvider } from "./providers/groq";
import { IsoquantProvider } from "./providers/isoquant";
import { roleForPurpose } from "./roles";
import { MockProvider, type MockProviderOptions } from "./providers/mock";
import { OpenAiProvider } from "./providers/openai";
import type { LLMProvider, LlmPurpose } from "./types";

export function getLlmProvider(
  env: Record<string, string | undefined> = process.env,
  mockOptions?: MockProviderOptions,
  purpose: LlmPurpose = "tutor",
): LLMProvider {
  const cfg = readAiEnv(env);

  if (cfg.provider === "mock") {
    return new MockProvider(mockOptions);
  }

  if (cfg.provider === "isoquant" && cfg.apiKeyConfigured) {
    const iso = readIsoquantEnv(env)!;
    // The role map (E2.2) picks the model: the checker checks, the writer does everything else.
    const model = roleForPurpose(purpose) === "checker" ? iso.checker : iso.writer;
    return new IsoquantProvider({
      apiKey: iso.apiKey,
      baseUrl: iso.baseUrl,
      model: model.model,
      family: model.family,
      jsonMode: model.jsonMode,
      reasoningControl: iso.reasoningControl,
    });
  }

  if (cfg.provider === "groq" && cfg.apiKeyConfigured) {
    return new GroqProvider({
      apiKey: env.GROQ_API_KEY?.trim() ?? "",
      baseUrl: resolveGroqBaseUrl(env.GROQ_BASE_URL),
      model: resolveGroqModelForPurpose(purpose, env),
    });
  }

  if (cfg.provider === "openai" && cfg.apiKeyConfigured) {
    return new OpenAiProvider({
      apiKey: env.OPENAI_API_KEY?.trim() ?? "",
      baseUrl: resolveOpenAiBaseUrl(env.OPENAI_BASE_URL),
      model: resolveOpenAiModelForPurpose(purpose, env),
      dpaNoRetention: env.AI_DPA_NO_RETENTION === "true",
    });
  }

  return new DisabledProvider();
}
