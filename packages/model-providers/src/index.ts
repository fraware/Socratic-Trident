/**
 * Model provider abstraction.
 * Provides a unified interface for calling LLM providers with schema enforcement.
 */

export type {
  ModelProvider,
  GenerateJSONOptions,
  GenerateTextOptions,
  ProviderResponse,
  ModelRunLock
} from "./types.js";

export { OpenAIProvider } from "./openai.js";
export { AnthropicMessagesProvider } from "./anthropic.js";
export { StubProvider } from "./stub.js";

import type { ModelProvider } from "./types.js";
import { StubProvider } from "./stub.js";
import { OpenAIProvider } from "./openai.js";
import { AnthropicMessagesProvider } from "./anthropic.js";

/**
 * Create a model provider instance for a given provider name.
 */
export function createProviderInstance(providerName: string): ModelProvider {
  const useRealModels = process.env.USE_REAL_MODELS === "true";

  if (!useRealModels) {
    return new StubProvider();
  }

  switch (providerName.toLowerCase()) {
    case "openai":
      return new OpenAIProvider();
    case "anthropic":
      return new AnthropicMessagesProvider();
    default:
      throw new Error(`Unknown provider: ${providerName}`);
  }
}

/**
 * Create a model provider based on environment configuration.
 * @deprecated Use createProviderInstance() for per-stance provider assignment
 */
export async function createProvider(): Promise<ModelProvider> {
  const providerName = process.env.MODEL_PROVIDER || "openai";
  return createProviderInstance(providerName);
}
