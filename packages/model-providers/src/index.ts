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
export {
  PrimeIntellectProvider,
  parsePrimeIntellectModelJson,
  getPrimeChoiceFinishReason
} from "./prime-intellect.js";
export {
  setPrimeIntellectTelemetrySinks,
  clearPrimeIntellectTelemetrySinks,
  type PrimeIntellectRequestTelemetry,
  type PrimeIntellectRetryTelemetry
} from "./provider-metrics.js";
export {
  DEFAULT_MODEL_PROVIDER,
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_PRIME_INTELLECT_MODEL,
  resolveDefaultModelName
} from "./model-defaults.js";

import type { ModelProvider } from "./types.js";
import { DEFAULT_MODEL_PROVIDER } from "./model-defaults.js";
import { StubProvider } from "./stub.js";
import { OpenAIProvider } from "./openai.js";
import { AnthropicMessagesProvider } from "./anthropic.js";
import { PrimeIntellectProvider } from "./prime-intellect.js";

const providerCache = new Map<string, ModelProvider>();

function hashKeyMaterial(input: string): string {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return String(hash);
}

/**
 * Create a model provider instance for a given provider name.
 */
export function createProviderInstance(providerName: string): ModelProvider {
  const useRealModels = process.env.USE_REAL_MODELS !== "false";
  
  // eslint-disable-next-line no-console
  console.log(`[MODEL_PROVIDERS] Creating provider instance: ${providerName}, USE_REAL_MODELS=${useRealModels}`);

  if (!useRealModels) {
    // eslint-disable-next-line no-console
    console.log(`[MODEL_PROVIDERS] Using StubProvider (USE_REAL_MODELS=false)`);
    return new StubProvider();
  }

  const normalizedProvider = providerName.toLowerCase();
  const cacheKey = `${normalizedProvider}:${process.env.MODEL_NAME || ""}:${process.env.PRIME_INTELLECT_MODEL || ""}:${process.env.PRIME_INTELLECT_BASE_URL || ""}:${hashKeyMaterial(
    process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.PRIME_INTELLECT_API_KEY || ""
  )}`;
  const cached = providerCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  let provider: ModelProvider;
  switch (normalizedProvider) {
    case "openai":
      // eslint-disable-next-line no-console
      console.log(`[MODEL_PROVIDERS] Creating OpenAIProvider`);
      try {
        provider = new OpenAIProvider();
        // eslint-disable-next-line no-console
        console.log(`[MODEL_PROVIDERS] OpenAIProvider created successfully`);
        break;
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        // eslint-disable-next-line no-console
        console.error(`[MODEL_PROVIDERS] Failed to create OpenAIProvider:`, errorMsg);
        throw error;
      }
    case "anthropic":
      // eslint-disable-next-line no-console
      console.log(`[MODEL_PROVIDERS] Creating AnthropicMessagesProvider`);
      provider = new AnthropicMessagesProvider();
      break;
    case "prime_intellect":
      provider = new PrimeIntellectProvider();
      break;
    default:
      // eslint-disable-next-line no-console
      console.error(`[MODEL_PROVIDERS] Unknown provider: ${providerName}`);
      throw new Error(`Unknown provider: ${providerName}`);
  }
  providerCache.set(cacheKey, provider);
  return provider;
}

/**
 * Create a model provider based on environment configuration.
 * @deprecated Use createProviderInstance() for per-stance provider assignment
 */
export async function createProvider(): Promise<ModelProvider> {
  const providerName = process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER;
  return createProviderInstance(providerName);
}
