/**
 * Default model IDs when MODEL_NAME / provider-specific env is unset.
 * Anthropic IDs: https://docs.anthropic.com/en/docs/about-claude/models/overview
 */

/** Default routing when `MODEL_PROVIDER` is unset (Prime Intellect + OpenAI-class model id on their API). */
export const DEFAULT_MODEL_PROVIDER = "prime_intellect";

export const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-6";

export const DEFAULT_OPENAI_MODEL = "gpt-5";

/** Default hosted model id when using Prime Intellect (OpenAI-compatible name on their API). */
export const DEFAULT_PRIME_INTELLECT_MODEL = "openai/gpt-5";

/**
 * Resolve the model name for a provider from environment and defaults.
 */
export function resolveDefaultModelName(provider: string): string {
  const p = provider.toLowerCase();
  if (p === "prime_intellect") {
    return (
      process.env.PRIME_INTELLECT_MODEL ||
      process.env.MODEL_NAME ||
      DEFAULT_PRIME_INTELLECT_MODEL
    );
  }
  if (p === "anthropic") {
    return process.env.MODEL_NAME || DEFAULT_ANTHROPIC_MODEL;
  }
  if (p === "openai") {
    return process.env.MODEL_NAME || DEFAULT_OPENAI_MODEL;
  }
  return process.env.MODEL_NAME || "stub-model";
}
