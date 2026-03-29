/**
 * Type definitions for model provider abstraction.
 */

export interface GenerateJSONOptions {
  system: string;
  user: string;
  schema: Record<string, unknown>; // JSON Schema object
  model: string;
  temperature?: number;
  max_tokens?: number;
  timeout_ms?: number;
  signal?: AbortSignal;
  metadata?: Record<string, unknown>;
  /**
   * Prime Intellect / OpenAI-compatible: use only `response_format: { type: "json_object" }`
   * (no `json_schema`). Large position schemas often fail or return empty content on some gateways;
   * the user prompt still defines the expected shape.
   */
  json_object_only?: boolean;
}

export interface GenerateTextOptions {
  system: string;
  user: string;
  model: string;
  temperature?: number;
  max_tokens?: number;
  timeout_ms?: number;
  signal?: AbortSignal;
  metadata?: Record<string, unknown>;
  /**
   * Prime Intellect / OpenAI-compatible chat: `response_format: { type: "json_object" }`.
   * Improves debate position fallbacks when plain chat returns empty `content` but JSON elsewhere.
   */
  json_mode?: boolean;
}

export interface ProviderResponse {
  json?: unknown;
  text?: string;
  raw: unknown; // Raw provider response for debugging
  latency_ms: number;
  provider: string;
  model: string;
  repairs?: number; // Number of repair attempts (0 if schema was enforced)
}

export interface ModelProvider {
  /**
   * Generate JSON output with schema enforcement (Structured Outputs).
   * Returns schema-valid JSON or throws an error.
   */
  generateJSON(options: GenerateJSONOptions): Promise<ProviderResponse>;

  /**
   * Generate plain text output.
   */
  generateText(options: GenerateTextOptions): Promise<ProviderResponse>;

  /**
   * Provider name (e.g., "openai", "anthropic")
   */
  readonly name: string;

  /**
   * Whether this provider supports Structured Outputs / schema enforcement.
   */
  readonly supportsStructuredOutputs: boolean;
}

export interface ModelRunLock {
  provider: string;
  model: string;
  temperature?: number;
  schema_mode?: "structured_outputs" | "repair_loop" | "none";
  timestamp: string; // ISO 8601
}
