import { describe, expect, it } from "vitest";
import {
  classifyProviderErrorMessage,
  messageKeyFromError,
  recordPositionFailure,
  summarizePositionFailures
} from "../src/position-telemetry.js";
import type { DebateTrace } from "../src/types.js";

describe("position-telemetry", () => {
  it("classifies refusal and truncation hints", () => {
    expect(classifyProviderErrorMessage("Prime Intellect refusal: no")).toBe("REFUSAL");
    expect(classifyProviderErrorMessage("non-JSON content finish_reason=length")).toBe("TRUNCATION");
  });

  it("records failures and summarizePositionFailures returns tail", () => {
    const trace: DebateTrace = {
      errors: [],
      position_failures: [],
      persona_calls: [],
      timings_ms: { total: 0 },
      truncation: []
    };
    recordPositionFailure(trace, {
      stance: "PROPONENT",
      stage: "position:test",
      class: "PARSE_NON_JSON",
      message_key: "x"
    });
    expect(trace.position_failures?.length).toBe(1);
    const sum = summarizePositionFailures(trace, 5);
    expect(sum[0]?.class).toBe("PARSE_NON_JSON");
  });

  it("messageKeyFromError collapses whitespace and caps length", () => {
    expect(messageKeyFromError("a\n\tb", 10)).toBe("a b");
    expect(messageKeyFromError("123456789012345", 12)).toBe("123456789012…");
  });
});
