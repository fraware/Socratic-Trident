/**
 * Anthropic provider implementation using Messages API with Structured Outputs.
 * Uses Anthropic's native structured output mechanisms (beta feature).
 */

import Anthropic from "@anthropic-ai/sdk";
import type {
  ModelProvider,
  GenerateJSONOptions,
  GenerateTextOptions,
  ProviderResponse
} from "./types.js";

// Type helpers for Anthropic SDK
type AnthropicMessage = Anthropic.Messages.Message;
type AnthropicContentBlock = Anthropic.Messages.ContentBlock;
type AnthropicToolUseBlock = Extract<AnthropicContentBlock, { type: "tool_use" }>;
type AnthropicTextBlock = Extract<AnthropicContentBlock, { type: "text" }>;

export class AnthropicMessagesProvider implements ModelProvider {
  readonly name = "anthropic";
  readonly supportsStructuredOutputs = true;

  private client: Anthropic;

  constructor(apiKey?: string) {
    const key = apiKey || process.env.ANTHROPIC_API_KEY;
    if (!key) {
      throw new Error(
        "ANTHROPIC_API_KEY environment variable is required for Anthropic provider"
      );
    }
    this.client = new Anthropic({ apiKey: key });
  }

  async generateJSON(options: GenerateJSONOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    try {
      // Anthropic supports structured outputs via the `tools` parameter with `tool_choice`
      // We use a single tool definition with the schema, and force the model to use it
      const message = await this.client.messages.create({
        model: options.model,
        max_tokens: options.max_tokens ?? 4096,
        system: options.system,
        messages: [
          {
            role: "user",
            content: options.user
          }
        ],
        tools: [
          {
            name: "output_json",
            description: "Output the response as JSON matching the provided schema",
            input_schema: {
              type: "object",
              ...options.schema
            } as any // Anthropic SDK InputSchema type
          }
        ],
        tool_choice: {
          type: "tool",
          name: "output_json"
        },
        temperature: options.temperature ?? 0.7
      });

      const latency_ms = Date.now() - startTime;

      // Extract JSON from tool use content
      const content = message.content;
      if (!content || content.length === 0) {
        throw new Error("No content in Anthropic response");
      }

      // Find the tool use block
      const toolUseBlock = content.find(
        (block): block is AnthropicToolUseBlock => block.type === "tool_use"
      );

      if (!toolUseBlock || toolUseBlock.name !== "output_json") {
        throw new Error("Expected tool_use block with name 'output_json' not found");
      }

      let json: unknown;
      try {
        json = typeof toolUseBlock.input === "string"
          ? JSON.parse(toolUseBlock.input)
          : toolUseBlock.input;
      } catch (parseError) {
        throw new Error(
          `Failed to parse JSON from Anthropic tool use input: ${parseError instanceof Error ? parseError.message : String(parseError)}`
        );
      }

      return {
        json,
        raw: message,
        latency_ms,
        provider: this.name,
        model: options.model,
        repairs: 0 // Structured outputs via tool_choice guarantee schema compliance
      };
    } catch (error) {
      const latency_ms = Date.now() - startTime;
      throw new Error(
        `Anthropic generateJSON failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  async generateText(options: GenerateTextOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    try {
      const message = await this.client.messages.create({
        model: options.model,
        max_tokens: options.max_tokens ?? 4096,
        system: options.system,
        messages: [
          {
            role: "user",
            content: options.user
          }
        ],
        temperature: options.temperature ?? 0.7
      });

      const latency_ms = Date.now() - startTime;

      // Extract text from content blocks
      const textBlocks = message.content
        .filter((block): block is AnthropicTextBlock => block.type === "text")
        .map((block) => block.text);

      const text = textBlocks.join("\n");

      return {
        text,
        raw: message,
        latency_ms,
        provider: this.name,
        model: options.model,
        repairs: 0
      };
    } catch (error) {
      const latency_ms = Date.now() - startTime;
      throw new Error(
        `Anthropic generateText failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
}
