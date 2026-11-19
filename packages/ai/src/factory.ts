import {
  readAiEnv,
  resolveGroqBaseUrl,
  resolveGroqModel,
  resolveOpenAiBaseUrl,
  resolveOpenAiModel,
} from "./env";
import { DisabledProvider } from "./providers/disabled";
import { GroqProvider } from "./providers/groq";
import { MockProvider, type MockProviderOptions } from "./providers/mock";
import { OpenAiProvider } from "./providers/openai";
import type { LLMProvider } from "./types";

export function getLlmProvider(
  env: Record<string, string | undefined> = process.env,
  mockOptions?: MockProviderOptions,
): LLMProvider {
  const cfg = readAiEnv(env);

  if (cfg.provider === "mock") {
    return new MockProvider(mockOptions);
  }

  if (cfg.provider === "groq" && cfg.apiKeyConfigured) {
    return new GroqProvider({
      apiKey: env.GROQ_API_KEY?.trim() ?? "",
      baseUrl: resolveGroqBaseUrl(env.GROQ_BASE_URL),
      model: resolveGroqModel(env.LLM_MODEL_TUTOR || env.GROQ_MODEL),
    });
  }

  if (cfg.provider === "openai" && cfg.apiKeyConfigured) {
    return new OpenAiProvider({
      apiKey: env.OPENAI_API_KEY?.trim() ?? "",
      baseUrl: resolveOpenAiBaseUrl(env.OPENAI_BASE_URL),
      model: resolveOpenAiModel(env.LLM_MODEL_TUTOR),
    });
  }

  return new DisabledProvider();
}
