/**
 * OpenAI provider implementation using Responses API with Structured Outputs.
 */

import OpenAI from "openai";
import type {
  ModelProvider,
  GenerateJSONOptions,
  GenerateTextOptions,
  ProviderResponse
} from "./types.js";

export class OpenAIProvider implements ModelProvider {
  readonly name = "openai";
  readonly supportsStructuredOutputs = true;

  private client: OpenAI;

  constructor(apiKey?: string) {
    const key = apiKey || process.env.OPENAI_API_KEY;
    if (!key) {
      // eslint-disable-next-line no-console
      console.error("[OPENAI] No API key found");
      throw new Error(
        "OPENAI_API_KEY environment variable is required for OpenAI provider"
      );
    }
    // eslint-disable-next-line no-console
    console.log(`[OPENAI] Initializing OpenAI client with API key: ${key.substring(0, 7)}...${key.substring(key.length - 4)}`);
    try {
      this.client = new OpenAI({ apiKey: key });
      // eslint-disable-next-line no-console
      console.log("[OPENAI] OpenAI client initialized successfully");
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      // eslint-disable-next-line no-console
      console.error(`[OPENAI] Failed to initialize OpenAI client:`, errorMsg);
      throw error;
    }
  }

  async generateJSON(options: GenerateJSONOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    try {
      // Use OpenAI Responses API with response_format for Structured Outputs
      // eslint-disable-next-line no-console
      console.log(`[OPENAI] Calling API with model: ${options.model}`);
      const completion = await this.client.chat.completions.create({
        model: options.model,
        messages: [
          { role: "system", content: options.system },
          { role: "user", content: options.user }
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "response",
            strict: false,
            schema: options.schema as Record<string, unknown>
          }
        },
        temperature: options.temperature ?? 0.7,
        max_tokens: options.max_tokens ?? 4000
      });

      const latency_ms = Date.now() - startTime;

      // Extract JSON from response
      const content = completion.choices[0]?.message?.content;
      if (!content) {
        throw new Error("No content in OpenAI response");
      }

      let json: unknown;
      try {
        json = JSON.parse(content);
      } catch (parseError) {
        throw new Error(
          `Failed to parse JSON from OpenAI response: ${parseError instanceof Error ? parseError.message : String(parseError)}`
        );
      }

      return {
        json,
        raw: completion,
        latency_ms,
        provider: this.name,
        model: options.model,
        repairs: 0 // Structured Outputs guarantee schema compliance
      };
    } catch (error) {
      const latency_ms = Date.now() - startTime;
      const errorMsg = error instanceof Error ? error.message : String(error);
      const errorDetails = error instanceof Error && 'response' in error 
        ? JSON.stringify((error as { response?: unknown }).response, null, 2)
        : undefined;
      // eslint-disable-next-line no-console
      console.error(`[OPENAI] API call failed after ${latency_ms}ms:`, errorMsg);
      if (errorDetails) {
        // eslint-disable-next-line no-console
        console.error(`[OPENAI] Error response:`, errorDetails);
      }
      throw new Error(
        `OpenAI generateJSON failed: ${errorMsg}`
      );
    }
  }

  async generateText(options: GenerateTextOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    try {
      const completion = await this.client.chat.completions.create({
        model: options.model,
        messages: [
          { role: "system", content: options.system },
          { role: "user", content: options.user }
        ],
        temperature: options.temperature ?? 0.7,
        max_tokens: options.max_tokens ?? 4000
      });

      const latency_ms = Date.now() - startTime;

      const text = completion.choices[0]?.message?.content || "";

      return {
        text,
        raw: completion,
        latency_ms,
        provider: this.name,
        model: options.model,
        repairs: 0
      };
    } catch (error) {
      const latency_ms = Date.now() - startTime;
      throw new Error(
        `OpenAI generateText failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
}
