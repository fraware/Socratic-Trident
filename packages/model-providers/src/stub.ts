/**
 * Stub provider for testing (returns mock responses).
 */

import type {
  ModelProvider,
  GenerateJSONOptions,
  GenerateTextOptions,
  ProviderResponse
} from "./types.js";

export class StubProvider implements ModelProvider {
  readonly name = "stub";
  readonly supportsStructuredOutputs = false;

  async generateJSON(options: GenerateJSONOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    // Generate mock JSON based on schema structure
    const mockJson = this.generateMockJSON(options.schema);

    const latency_ms = Date.now() - startTime;

    return {
      json: mockJson,
      raw: { stub: true },
      latency_ms,
      provider: this.name,
      model: options.model,
      repairs: 0
    };
  }

  async generateText(options: GenerateTextOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    const mockText = "Mock text response";

    const latency_ms = Date.now() - startTime;

    return {
      text: mockText,
      raw: { stub: true },
      latency_ms,
      provider: this.name,
      model: options.model,
      repairs: 0
    };
  }

  private generateMockJSON(schema: Record<string, unknown>): unknown {
    // Simple mock generator - returns empty object for now
    // In a real stub, you might want to generate more realistic data
    return {};
  }
}
