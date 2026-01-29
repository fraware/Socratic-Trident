/**
 * Tests for argument graph v1 construction and evidence discipline.
 */

import { describe, it, expect } from "vitest";
import { buildArgumentGraph } from "../src/orchestrator.js";
import { checkEvidenceDisciplineForArgumentGraph } from "../src/evidence-discipline.js";
import type { Position, EvidenceItem, ArgumentGraph, ClaimNode, EvidenceNode } from "../src/types.js";

describe("buildArgumentGraph", () => {
  const createMockPosition = (stanceId: string, thesis: string): Position => {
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
            assumptions: ["Assumption A"],
            uncertainty_note: null
          }
        ],
        best_supporting_evidence: ["ev_1"]
      },
      vulnerabilities: {
        best_counterarguments: ["Counterargument 1"],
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
  };

  it("constructs graph with claim, evidence, counterclaim, and assumption nodes", () => {
    const positions = [
      createMockPosition("A", "Thesis A"),
      createMockPosition("B", "Thesis B")
    ];

    const graph = buildArgumentGraph(positions);

    expect(graph.version).toBe("argument_graph.v1");
    expect(graph.nodes.length).toBeGreaterThan(0);
    expect(graph.edges.length).toBeGreaterThan(0);

    // Check for claim nodes
    const claimNodes = graph.nodes.filter((n) => n.kind === "claim");
    expect(claimNodes.length).toBe(2);

    // Check for evidence nodes
    const evidenceNodes = graph.nodes.filter((n) => n.kind === "evidence");
    expect(evidenceNodes.length).toBe(2);

    // Check for counterclaim nodes
    const counterclaimNodes = graph.nodes.filter((n) => n.kind === "counterclaim");
    expect(counterclaimNodes.length).toBe(2);

    // Check for assumption nodes
    const assumptionNodes = graph.nodes.filter((n) => n.kind === "assumption");
    expect(assumptionNodes.length).toBeGreaterThan(0);
  });

  it("claim nodes have required fields: position_id, claim_id, evidence_ids", () => {
    const positions = [createMockPosition("A", "Thesis A")];
    const graph = buildArgumentGraph(positions);

    const claimNodes = graph.nodes.filter((n) => n.kind === "claim") as ClaimNode[];
    expect(claimNodes.length).toBe(1);

    const claimNode = claimNodes[0];
    expect(claimNode.position_id).toBe("A");
    expect(claimNode.claim_id).toBe("claim_A_1");
    expect(Array.isArray(claimNode.evidence_ids)).toBe(true);
    expect(claimNode.evidence_ids).toContain("ev_1");
  });

  it("creates supports edges from evidence to claims", () => {
    const positions = [createMockPosition("A", "Thesis A")];
    const graph = buildArgumentGraph(positions);

    const supportsEdges = graph.edges.filter((e) => e.kind === "supports");
    expect(supportsEdges.length).toBeGreaterThan(0);

    const evToClaimEdge = supportsEdges.find((e) => e.from === "ev_1" && e.to === "claim_A_1");
    expect(evToClaimEdge).toBeDefined();
  });

  it("creates depends_on edges from claims to assumptions", () => {
    const positions = [createMockPosition("A", "Thesis A")];
    const graph = buildArgumentGraph(positions);

    const dependsOnEdges = graph.edges.filter((e) => e.kind === "depends_on");
    expect(dependsOnEdges.length).toBeGreaterThan(0);

    const claimToAssumptionEdge = dependsOnEdges.find(
      (e) => e.from === "claim_A_1" && e.to.startsWith("assumption_")
    );
    expect(claimToAssumptionEdge).toBeDefined();
  });

  it("creates attacks edges from counterclaims to claims", () => {
    const positions = [createMockPosition("A", "Thesis A")];
    const graph = buildArgumentGraph(positions);

    const attacksEdges = graph.edges.filter((e) => e.kind === "attacks");
    expect(attacksEdges.length).toBeGreaterThan(0);

    const counterclaimToClaimEdge = attacksEdges.find(
      (e) => e.from.startsWith("counterclaim_") && e.to === "claim_A_1"
    );
    expect(counterclaimToClaimEdge).toBeDefined();
  });
});

describe("checkEvidenceDisciplineForArgumentGraph", () => {
  const createMockEvidencePack = (): EvidenceItem[] => [
    {
      evidence_id: "ev_1",
      uri: "https://example.com/1",
      source_type: "article" as const,
      reliability: { tier: 1, rationale: "High quality" },
      relevance: 3
    },
    {
      evidence_id: "ev_2",
      uri: "https://example.com/2",
      source_type: "paper" as const,
      reliability: { tier: 1, rationale: "Peer reviewed" },
      relevance: 3
    }
  ];

  it("passes when all claim evidence_ids exist in evidence pack and graph", () => {
    const graph: ArgumentGraph = {
      version: "argument_graph.v1",
      nodes: [
        {
          id: "claim_1",
          kind: "claim",
          position_id: "A",
          claim_id: "claim_1",
          claim_text: "Test claim",
          claim_type: "factual",
          claim_strength: "high",
          evidence_ids: ["ev_1"],
          has_uncertainty_marker: false,
          assumptions: []
        } as ClaimNode,
        {
          id: "ev_1",
          kind: "evidence",
          position_id: "A",
          evidence_id: "ev_1",
          uri: "https://example.com/1",
          source_type: "article"
        } as EvidenceNode
      ],
      edges: [
        { from: "ev_ev_1", to: "claim_1", kind: "supports" }
      ]
    };

    const result = checkEvidenceDisciplineForArgumentGraph(graph, createMockEvidencePack());
    expect(result.valid).toBe(true);
    expect(result.violations.length).toBe(0);
  });

  it("fails when claim references unknown evidence_id", () => {
    const graph: ArgumentGraph = {
      version: "argument_graph.v1",
      nodes: [
        {
          id: "claim_1",
          kind: "claim",
          position_id: "A",
          claim_id: "claim_1",
          claim_text: "Test claim",
          claim_type: "factual",
          claim_strength: "high",
          evidence_ids: ["ev_unknown"],
          has_uncertainty_marker: false,
          assumptions: []
        } as ClaimNode
      ],
      edges: []
    };

    const result = checkEvidenceDisciplineForArgumentGraph(graph, createMockEvidencePack());
    expect(result.valid).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.violations[0].type).toBe("unknown_evidence_id");
    expect(result.violations[0].evidence_id).toBe("ev_unknown");
  });

  it("fails when claim references evidence_id not present as graph node", () => {
    const graph: ArgumentGraph = {
      version: "argument_graph.v1",
      nodes: [
        {
          id: "claim_1",
          kind: "claim",
          position_id: "A",
          claim_id: "claim_1",
          claim_text: "Test claim",
          claim_type: "factual",
          claim_strength: "high",
          evidence_ids: ["ev_1"],
          has_uncertainty_marker: false,
          assumptions: []
        } as ClaimNode
        // Missing evidence node for ev_1
      ],
      edges: []
    };

    const result = checkEvidenceDisciplineForArgumentGraph(graph, createMockEvidencePack());
    expect(result.valid).toBe(false);
    const violation = result.violations.find(
      (v) => v.message.includes("not present as an evidence node")
    );
    expect(violation).toBeDefined();
  });

  it("passes when claim has uncertainty marker instead of evidence_ids", () => {
    const graph: ArgumentGraph = {
      version: "argument_graph.v1",
      nodes: [
        {
          id: "claim_1",
          kind: "claim",
          position_id: "A",
          claim_id: "claim_1",
          claim_text: "Test claim",
          claim_type: "factual",
          claim_strength: "high",
          evidence_ids: [],
          has_uncertainty_marker: true,
          uncertainty_note: "Uncertain due to limited data",
          assumptions: []
        } as ClaimNode
      ],
      edges: []
    };

    const result = checkEvidenceDisciplineForArgumentGraph(graph, createMockEvidencePack());
    expect(result.valid).toBe(true);
  });

  it("fails when claim has neither evidence_ids nor uncertainty marker", () => {
    const graph: ArgumentGraph = {
      version: "argument_graph.v1",
      nodes: [
        {
          id: "claim_1",
          kind: "claim",
          position_id: "A",
          claim_id: "claim_1",
          claim_text: "Test claim",
          claim_type: "factual",
          claim_strength: "high",
          evidence_ids: [],
          has_uncertainty_marker: false,
          assumptions: []
        } as ClaimNode
      ],
      edges: []
    };

    const result = checkEvidenceDisciplineForArgumentGraph(graph, createMockEvidencePack());
    expect(result.valid).toBe(false);
    const violation = result.violations.find((v) => v.type === "missing_citation");
    expect(violation).toBeDefined();
  });
});
