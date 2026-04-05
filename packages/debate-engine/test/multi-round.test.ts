/**
 * Tests for multi-round debate flow (critique and revision).
 */

import { describe, it, expect, beforeEach } from "vitest";
import { runDebate } from "../src/orchestrator.js";
import type { DebateInput, Position } from "../src/types.js";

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

  it("fast mode disables multi-round path", async () => {
    process.env.DEBATE_MULTIROUND = "true";
    const input: DebateInput = {
      user_query: "Fast mode query",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 3 },
        model_pool: [{ provider: "stub", model: "stub-model", mode: "chat" }],
        time_budget_ms: 4800,
        fast_mode: true
      },
      evidence_pack: []
    };
    const result = await runDebate(input);
    expect(result.success).toBe(true);
    if (result.success && result.output) {
      expect(result.output.rounds).toBeUndefined();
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

  it("always emits numeric round on tournament matches", async () => {
    delete process.env.DEBATE_MULTIROUND;

    const input: DebateInput = {
      user_query: "Tournament round field regression test",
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
            mode: "chat",
          },
        ],
        time_budget_ms: 60000,
      },
      evidence_pack: [],
    };

    const result = await runDebate(input);
    expect(result.success).toBe(true);
    if (result.success && result.output) {
      const matches = result.output.tournament?.matches ?? [];
      expect(matches.length).toBeGreaterThan(0);
      for (const match of matches) {
        expect(typeof match.round).toBe("number");
        expect(Number.isFinite(match.round)).toBe(true);
        expect(match.round).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("emits decision_support matching decision_support.v1 (stub path)", async () => {
    delete process.env.DEBATE_MULTIROUND;

    const input: DebateInput = {
      user_query: "Decision support regression test",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 1 },
        model_pool: [{ provider: "stub", model: "stub-model", mode: "chat" }],
        time_budget_ms: 60000,
      },
      evidence_pack: [],
    };

    const result = await runDebate(input);
    expect(result.success).toBe(true);
    if (result.success && result.output) {
      const ds = result.output.decision_support;
      expect(ds).toBeDefined();
      expect(ds?.version).toBe("decision_support.v1");
      expect(Array.isArray(ds?.options)).toBe(true);
      expect((ds?.options.length ?? 0)).toBeGreaterThan(0);
      expect(ds?.options.some((o) => o.recommended)).toBe(true);
      const first = ds?.options[0];
      expect(first?.links).toBeDefined();
      expect(Array.isArray(first?.links.claim_ids)).toBe(true);
      expect(Array.isArray(first?.links.crux_ids)).toBe(true);
      expect(Array.isArray(first?.links.evidence_ids)).toBe(true);
    }
  });

  it("emits simulation_model with deterministic payload shape", async () => {
    delete process.env.DEBATE_MULTIROUND;

    const input: DebateInput = {
      user_query: "Scenario simulator regression test",
      clarifications: {},
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 1 },
        model_pool: [{ provider: "stub", model: "stub-model", mode: "chat" }],
        time_budget_ms: 60000,
      },
      evidence_pack: [],
    };

    const result = await runDebate(input);
    expect(result.success).toBe(true);
    if (result.success && result.output) {
      const model = result.output.simulation_model;
      expect(model).toBeDefined();
      expect(Array.isArray(model?.assumptions)).toBe(true);
      expect(Array.isArray(model?.cruxes)).toBe(true);
      expect(Array.isArray(model?.dependency_edges)).toBe(true);
      expect(Array.isArray(model?.delta_projection)).toBe(true);
    }
  });

  it("emits genericness trace metrics with soft gate semantics", async () => {
    process.env.DEBATE_MULTIROUND = "true";
    const input: DebateInput = {
      user_query: "Should city government cap short-term rentals in downtown neighborhoods?",
      clarifications: {},
      inquiry_qa: [
        { question: "What is the time horizon?", answer: "2 years" },
        { question: "Any specific constraints?", answer: "Enforcement budget is fixed" }
      ],
      debate_config: {
        min_positions: 2,
        target_positions: 2,
        personas: ["PROPONENT", "DEVILS_ADVOCATE"],
        rounds: { max_rounds: 2 },
        model_pool: [{ provider: "stub", model: "stub-model", mode: "chat" }],
        time_budget_ms: 60000
      },
      evidence_pack: []
    };

    const result = await runDebate(input);
    expect(result.success).toBe(true);
    if (result.success && result.output) {
      expect(result.output.trace.genericness).toBeDefined();
      const g = result.output.trace.genericness;
      expect(g?.gate_mode).toBe("soft_warn");
      expect(typeof g?.combined_score).toBe("number");
      expect(typeof g?.dynamic_threshold).toBe("number");
      expect(g?.combined_score ?? 0).toBeGreaterThanOrEqual(0);
      expect(g?.combined_score ?? 0).toBeLessThanOrEqual(1);
      expect(g?.dynamic_threshold ?? 0).toBeGreaterThanOrEqual(0.2);
      expect(g?.dynamic_threshold ?? 0).toBeLessThanOrEqual(0.4);
    }
  });
});
