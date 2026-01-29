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
  
  // eslint-disable-next-line no-console
  console.log(`[MODEL_PROVIDERS] Creating provider instance: ${providerName}, USE_REAL_MODELS=${useRealModels}`);

  if (!useRealModels) {
    // eslint-disable-next-line no-console
    console.log(`[MODEL_PROVIDERS] Using StubProvider (USE_REAL_MODELS=false)`);
    return new StubProvider();
  }

  switch (providerName.toLowerCase()) {
    case "openai":
      // eslint-disable-next-line no-console
      console.log(`[MODEL_PROVIDERS] Creating OpenAIProvider`);
      try {
        const provider = new OpenAIProvider();
        // eslint-disable-next-line no-console
        console.log(`[MODEL_PROVIDERS] OpenAIProvider created successfully`);
        return provider;
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        // eslint-disable-next-line no-console
        console.error(`[MODEL_PROVIDERS] Failed to create OpenAIProvider:`, errorMsg);
        throw error;
      }
    case "anthropic":
      // eslint-disable-next-line no-console
      console.log(`[MODEL_PROVIDERS] Creating AnthropicMessagesProvider`);
      return new AnthropicMessagesProvider();
    default:
      // eslint-disable-next-line no-console
      console.error(`[MODEL_PROVIDERS] Unknown provider: ${providerName}`);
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
