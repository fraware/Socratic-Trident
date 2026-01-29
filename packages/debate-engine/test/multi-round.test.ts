/**
 * Tests for multi-round debate flow (critique and revision).
 */

import { describe, it, expect, beforeEach } from "vitest";
import { runDebate, type OrchestratorResult } from "../src/orchestrator.js";
import type { DebateInput, Position, DebateOutput } from "../src/types.js";

// Mock positions for testing
function createMockPosition(stanceId: string, thesis: string): Position {
  return {
    stance_id: stanceId,
    stance: "PROPONENT" as const,
    model_ref: {
      provider: "stub",
      model: "stub-model"
    },
    thesis,
    steelman: {
      argument_md: `Argument for ${thesis}`,
      key_claims: [
        {
          claim_id: `claim_${stanceId}_1`,
          text: `Claim 1 for ${thesis}`,
          type: "factual" as const,
          strength: "high" as const,
          supported_by: ["ev_1"],
          attacked_by: [],
          assumptions: [],
          uncertainty_note: null
        }
      ],
      best_supporting_evidence: ["ev_1"]
    },
    vulnerabilities: {
      best_counterarguments: [],
      disconfirming_evidence_needed: [],
      known_failure_modes: []
    },
    evidence: [
      {
        evidence_id: "ev_1",
        uri: "https://example.com/1",
        source_type: "article" as const,
        reliability: {
          tier: 1,
          rationale: "High quality"
        },
        relevance: 3
      }
    ],
    confidence: {
      overall: 3,
      calibration_note: "Moderate confidence"
    },
    safety: {
      policy_flags: []
    }
  };
}

describe("Multi-round debate flow", () => {
  const originalEnv = process.env.DEBATE_MULTIROUND;

  beforeEach(() => {
    // Reset env var
    if (originalEnv === undefined) {
      delete process.env.DEBATE_MULTIROUND;
    } else {
      process.env.DEBATE_MULTIROUND = originalEnv;
    }
  });

  it("runs single-round mode by default (DEBATE_MULTIROUND not set)", async () => {
    delete process.env.DEBATE_MULTIROUND;

    const input: DebateInput = {
      user_query: "Test query",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 1 },
        model_pool: [
          {
            provider: "stub",
            model: "stub-model",
            mode: "chat"
          }
        ],
        time_budget_ms: 60000
      },
      evidence_pack: []
    };

    const result = await runDebate(input);

    expect(result.success).toBe(true);
    if (result.success && result.output) {
      expect(result.output.rounds).toBeUndefined();
      expect(result.output.positions.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("runs multi-round mode when DEBATE_MULTIROUND=true", async () => {
    process.env.DEBATE_MULTIROUND = "true";

    const input: DebateInput = {
      user_query: "Test query",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 2 },
        model_pool: [
          {
            provider: "stub",
            model: "stub-model",
            mode: "chat"
          }
        ],
        time_budget_ms: 60000
      },
      evidence_pack: []
    };

    const result = await runDebate(input);

    expect(result.success).toBe(true);
    if (result.success && result.output) {
      // Multi-round mode should include rounds array
      expect(result.output.rounds).toBeDefined();
      if (result.output.rounds) {
        expect(result.output.rounds.length).toBeGreaterThan(0);
        
        // Should have Round 1 (position generation)
        const round1 = result.output.rounds.find((r) => r.round_number === 1);
        expect(round1).toBeDefined();
        expect(round1?.round_type).toBe("position_generation");
        
        // Should have Round 1.5 (critique) if 2+ positions
        if (result.output.positions.length >= 2) {
          const round15 = result.output.rounds.find((r) => r.round_number === 1.5);
          expect(round15).toBeDefined();
          expect(round15?.round_type).toBe("critique");
          
          // Should have Round 2 (revision) if critiques exist
          const round2 = result.output.rounds.find((r) => r.round_number === 2);
          if (round15 && round15.outputs.length > 0) {
            expect(round2).toBeDefined();
            expect(round2?.round_type).toBe("revision");
          }
        }
      }
    }
  });

  it("records round metadata correctly", async () => {
    process.env.DEBATE_MULTIROUND = "true";

    const input: DebateInput = {
      user_query: "Test query",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 2 },
        model_pool: [
          {
            provider: "stub",
            model: "stub-model",
            mode: "chat"
          }
        ],
        time_budget_ms: 60000
      },
      evidence_pack: []
    };

    const result = await runDebate(input);

    expect(result.success).toBe(true);
    if (result.success && result.output && result.output.rounds) {
      for (const round of result.output.rounds) {
        expect(round.round_number).toBeGreaterThan(0);
        expect(["position_generation", "critique", "revision"]).toContain(round.round_type);
        expect(round.timestamp).toBeDefined();
        expect(round.model_run_lock).toBeDefined();
        expect(round.model_run_lock.provider).toBeDefined();
        expect(round.model_run_lock.model).toBeDefined();
        expect(round.prompt_version).toBeDefined();
        expect(round.outputs).toBeDefined();
        expect(Array.isArray(round.outputs)).toBe(true);
        
        for (const output of round.outputs) {
          expect(output.stance_id).toBeDefined();
          expect(["position", "critique", "revision"]).toContain(output.output_type);
          expect(output.output).toBeDefined();
        }
      }
    }
  });

  it("maintains revision chain verifiability", async () => {
    process.env.DEBATE_MULTIROUND = "true";

    const input: DebateInput = {
      user_query: "Test query",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 2 },
        model_pool: [
          {
            provider: "stub",
            model: "stub-model",
            mode: "chat"
          }
        ],
        time_budget_ms: 60000
      },
      evidence_pack: []
    };

    const result = await runDebate(input);

    expect(result.success).toBe(true);
    if (result.success && result.output && result.output.rounds) {
      // Find original and revised positions
      const round1 = result.output.rounds.find((r) => r.round_number === 1);
      const round2 = result.output.rounds.find((r) => r.round_number === 2);
      
      if (round1 && round2) {
        // Original positions should be in Round 1
        const originalPositions = round1.outputs.filter((o) => o.output_type === "position");
        expect(originalPositions.length).toBeGreaterThan(0);
        
        // Revised positions should be in Round 2
        const revisedPositions = round2.outputs.filter((o) => o.output_type === "revision");
        expect(revisedPositions.length).toBeGreaterThan(0);
        
        // Each revised position should have revision_note
        for (const revised of revisedPositions) {
          const position = revised.output as Position;
          expect(position.revision_note).toBeDefined();
          expect(typeof position.revision_note).toBe("string");
        }
      }
    }
  });

  it("enforces evidence discipline on critiques", async () => {
    process.env.DEBATE_MULTIROUND = "true";

    const input: DebateInput = {
      user_query: "Test query",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 2 },
        model_pool: [
          {
            provider: "stub",
            model: "stub-model",
            mode: "chat"
          }
        ],
        time_budget_ms: 60000,
        evidence_strictness: "log_only" // Use log_only to allow continuation
      },
      evidence_pack: [],
      evidence_pack_full: {
        provided: [
          {
            evidence_id: "ev_1",
            uri: "https://example.com/1",
            hash_of_content_or_snippet: "hash1",
            provenance: {
              source: "manual",
              retrieved_by: "manual",
              retrieval_timestamp: new Date().toISOString(),
              confidence: null
            }
          }
        ],
        retrieved: [],
        decoy: []
      }
    };

    const result = await runDebate(input);

    expect(result.success).toBe(true);
    // Evidence discipline violations should be logged but not fail in log_only mode
    if (result.success && result.output && result.output.trace) {
      // Check that evidence discipline was checked (errors may contain violations)
      expect(result.output.trace.errors).toBeDefined();
    }
  });
});
