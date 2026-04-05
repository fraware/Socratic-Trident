/**
 * Mock Data for Socratic Trident API
 * Deterministic, schema-valid responses for offline development and E2E tests
 */

import type {
  CreateSessionResponse,
  InquiryQuestionsResponse,
  DebateRunResponse,
  ResponseBundle,
  CommitReceipt,
  Position,
  Synthesis,
  EvidenceItem,
  TournamentResult,
  DebateRound,
  DecisionSupport,
  ClaimEvidenceDiagnostic,
  ScenarioSimulationModel,
} from "@/lib/types";

// ============================================
// Deterministic ID Generation
// ============================================

/**
 * Generate a deterministic session ID from query string
 */
export function generateSessionId(query: string): string {
  // Simple hash for determinism
  let hash = 0;
  for (let i = 0; i < query.length; i++) {
    const char = query.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return `mock-session-${Math.abs(hash).toString(16).padStart(8, "0")}`;
}

/**
 * Generate a deterministic timestamp
 */
export function getMockTimestamp(): string {
  return "2024-01-15T12:00:00.000Z";
}

// ============================================
// Mock Evidence Pack
// ============================================

export const mockEvidencePack: Record<string, EvidenceItem> = {
  "ev-001": {
    id: "ev-001",
    title: "Peer-reviewed study on topic effectiveness",
    url: "https://example.org/studies/2023/effectiveness-analysis",
    snippet: "The meta-analysis of 47 studies found statistically significant positive outcomes (p < 0.001) with an effect size of 0.72.",
    source: "Journal of Evidence-Based Research",
    retrieved_at: "2024-01-10T08:30:00Z",
  },
  "ev-002": {
    id: "ev-002",
    title: "Counterpoint analysis from skeptical perspective",
    url: "https://example.org/critiques/2023/methodology-concerns",
    snippet: "While results appear promising, the heterogeneity across studies (I² = 78%) suggests significant variation that warrants caution in interpretation.",
    source: "Critical Review Quarterly",
    retrieved_at: "2024-01-10T09:15:00Z",
  },
  "ev-003": {
    id: "ev-003",
    title: "Implementation case study",
    url: "https://example.org/cases/real-world-application",
    snippet: "In practical deployment, results varied significantly based on context. Urban settings showed 40% better outcomes than rural implementations.",
    source: "Applied Practice Journal",
    retrieved_at: "2024-01-10T10:00:00Z",
  },
  "ev-004": {
    id: "ev-004",
    title: "Economic cost-benefit analysis",
    url: "https://example.org/economics/2023/cost-analysis",
    snippet: "The estimated return on investment ranges from 1.2x to 3.4x depending on scale of implementation and timeline considered.",
    source: "Economic Policy Review",
    retrieved_at: "2024-01-10T11:30:00Z",
  },
};

// ============================================
// Mock Positions (≥2 for default dissent)
// ============================================

export const mockPositions: Position[] = [
  {
    stance: "PROPONENT",
    title: "Evidence supports the claim",
    argument: "Based on systematic review of available evidence, the claim has substantial empirical support. Multiple high-quality studies demonstrate consistent positive outcomes.",
    key_claims: [
      {
        text: "Meta-analysis shows statistically significant positive effect (p < 0.001)",
        supported_by: ["ev-001"],
      },
      {
        text: "Effect size of 0.72 indicates meaningful practical significance",
        supported_by: ["ev-001", "ev-004"],
      },
      {
        text: "Cost-benefit analysis suggests positive ROI in most scenarios",
        supported_by: ["ev-004"],
      },
    ],
    vulnerabilities: [
      "Heterogeneity across studies may limit generalizability",
      "Long-term effects beyond 2-year follow-up are unknown",
      "Publication bias may inflate effect estimates",
    ],
    what_would_change_mind: [
      "Replication failures in pre-registered studies",
      "Discovery of systematic methodological flaws",
      "Negative long-term outcome data",
    ],
  },
  {
    stance: "DEVILS_ADVOCATE",
    title: "Significant concerns warrant skepticism",
    argument: "While some evidence appears supportive, methodological issues and context-dependent results suggest the claim may be overstated. Critical examination reveals important caveats.",
    key_claims: [
      {
        text: "High heterogeneity (I² = 78%) indicates results are not consistent across contexts",
        supported_by: ["ev-002"],
      },
      {
        text: "Implementation in real-world settings shows highly variable outcomes",
        supported_by: ["ev-003"],
      },
      {
        text: "Context matters significantly: 40% outcome difference between settings",
        supported_by: ["ev-003"],
      },
    ],
    vulnerabilities: [
      "Critique may overweight methodological concerns vs. consistent signal",
      "Some heterogeneity is expected in complex interventions",
      "Perfect evidence is rarely achievable in practice",
    ],
    what_would_change_mind: [
      "Pre-registered replications with consistent positive results",
      "Mechanistic evidence explaining why it works",
      "Successful large-scale real-world implementations",
    ],
  },
];

// ============================================
// Mock Synthesis
// ============================================

export const mockSynthesis: Synthesis = {
  common_ground: [
    "Both positions agree the evidence shows some positive signal",
    "Methodological quality varies across studies",
    "Context and implementation quality matter for outcomes",
    "More research would strengthen confidence either way",
  ],
  cruxes: [
    { text: "How much weight to give heterogeneity in meta-analysis?" },
    { text: "Are real-world implementation challenges surmountable?" },
    { text: "Is the current evidence base sufficient for confident claims?" },
  ],
  minimal_answer: "The claim has partial empirical support but with important caveats. Evidence suggests positive effects exist but may be context-dependent and smaller than initial studies suggest.",
  decision_surface: {
    if_assumption_A_then: "If the meta-analytic signal is causal, interventions should replicate in pre-registered trials.",
    if_assumption_not_A_then: "If the signal is confounded or heterogeneous, policy claims should be narrower and context-specific.",
  },
  next_questions: [
    "What specific contexts show the strongest effects?",
    "What implementation factors predict success?",
    "Are there identifiable subgroups with different outcomes?",
    "What would a well-powered pre-registered replication look like?",
  ],
  recommended_next_questions: [
    "What would falsify the causal interpretation in your setting?",
  ],
};

export function createMockDecisionSupport(): DecisionSupport {
  return {
    version: "decision_support.v1",
    computed_at: getMockTimestamp(),
    options: [
      {
        id: "opt_PROPONENT",
        title: "Proponent",
        recommended: true,
        expected_upside: {
          text: "Highest upside under current evidence profile.",
          score_0_100: 82,
        },
        expected_downside: {
          text: "Sensitive to heterogeneity and implementation variance.",
          score_0_100: 34,
        },
        time_to_impact: "medium",
        reversibility: "medium",
        cost_level: "medium",
        confidence_band: "mid",
        confidence_interval: { low: 0.58, high: 0.84 },
        preconditions: ["Replication holds in target context"],
        kill_criteria: ["Replication fails in pre-registered follow-up"],
        safe_next_step: "Run a reversible trial with strict measurement.",
        earliest_disconfirming_signal: "No effect in the first trial cohort.",
        links: {
          claim_ids: ["claim_pro_1", "claim_pro_2"],
          crux_ids: ["crux_heterogeneity"],
          evidence_ids: ["ev-001", "ev-004"],
        },
      },
      {
        id: "opt_DEVILS_ADVOCATE",
        title: "Devils Advocate",
        recommended: false,
        expected_upside: {
          text: "Lower downside risk while evidence quality is uncertain.",
          score_0_100: 64,
        },
        expected_downside: {
          text: "Potentially misses upside if positive effect is robust.",
          score_0_100: 42,
        },
        time_to_impact: "short",
        reversibility: "high",
        cost_level: "low",
        confidence_band: "mid",
        confidence_interval: { low: 0.5, high: 0.76 },
        preconditions: ["Alternative explanation remains plausible"],
        kill_criteria: ["Strong replicated positive effect appears"],
        safe_next_step: "Collect disconfirming evidence before scaling.",
        earliest_disconfirming_signal: "Independent replication confirms large effect.",
        links: {
          claim_ids: ["claim_con_1"],
          crux_ids: ["crux_heterogeneity"],
          evidence_ids: ["ev-002", "ev-003"],
        },
      },
    ],
  };
}

export function createMockClaimEvidenceDiagnostics(): ClaimEvidenceDiagnostic[] {
  return [
    {
      claim_id: "claim_pro_1",
      evidence_strength_score: 86,
      grade: "B",
      dimensions: {
        source_quality: 88,
        recency_score: 83,
        corroboration_count: 2,
        conflict_flags_count: 0,
        citation_integrity: 94,
        coverage: 79,
      },
      supporting_evidence_ids: ["ev-001", "ev-004"],
      conflicting_evidence_ids: [],
      missing_evidence_notes: [],
    },
    {
      claim_id: "claim_con_1",
      evidence_strength_score: 68,
      grade: "D",
      dimensions: {
        source_quality: 71,
        recency_score: 76,
        corroboration_count: 1,
        conflict_flags_count: 2,
        citation_integrity: 80,
        coverage: 61,
      },
      supporting_evidence_ids: ["ev-002"],
      conflicting_evidence_ids: ["claim_pro_2"],
      missing_evidence_notes: ["Additional direct replication evidence recommended."],
    },
  ];
}

export function createMockScenarioSimulationModel(): ScenarioSimulationModel {
  return {
    assumptions: [
      { id: "assumption_replication_holds", label: "Replication holds", default_state: "on", confidence: 0.62 },
      { id: "assumption_context_transfer", label: "Context transfers", default_state: "on", confidence: 0.55 },
    ],
    cruxes: [
      {
        id: "crux_heterogeneity",
        label: "Heterogeneity interpretation",
        states: ["supports", "uncertain", "opposes"],
        default_state: "uncertain",
      },
    ],
    dependency_edges: [
      { from_type: "assumption", from_id: "assumption_replication_holds", to_type: "decision_option", to_id: "opt_PROPONENT", weight: 0.45 },
      { from_type: "assumption", from_id: "assumption_context_transfer", to_type: "ranking", to_id: "global_ranking", weight: 0.2 },
      { from_type: "crux", from_id: "crux_heterogeneity", to_type: "decision_option", to_id: "opt_DEVILS_ADVOCATE", weight: 0.38 },
    ],
    base_outcomes: {
      option_ordering: ["opt_PROPONENT", "opt_DEVILS_ADVOCATE"],
      option_confidence: [
        { option_id: "opt_PROPONENT", confidence: 0.71 },
        { option_id: "opt_DEVILS_ADVOCATE", confidence: 0.59 },
      ],
    },
    delta_projection: [
      {
        toggle_id: "assumption_replication_holds",
        toggle_type: "assumption",
        applied_state: "off",
        recommendation_rank_changes: [
          { option_id: "opt_PROPONENT", before_rank: 1, after_rank: 2, delta: 1 },
          { option_id: "opt_DEVILS_ADVOCATE", before_rank: 2, after_rank: 1, delta: -1 },
        ],
        confidence_changes: [
          { option_id: "opt_PROPONENT", before: 0.71, after: 0.62, delta: -0.09 },
          { option_id: "opt_DEVILS_ADVOCATE", before: 0.59, after: 0.63, delta: 0.04 },
        ],
        impacted_claim_ids: ["claim_pro_1", "claim_con_1"],
        impacted_option_ids: ["opt_PROPONENT", "opt_DEVILS_ADVOCATE"],
        top_impact_drivers: [
          { source_id: "assumption_replication_holds", target_id: "opt_PROPONENT", contribution: 0.45 },
          { source_id: "assumption_replication_holds", target_id: "global_ranking", contribution: 0.2 },
        ],
      },
      {
        toggle_id: "crux_heterogeneity",
        toggle_type: "crux",
        applied_state: "supports",
        recommendation_rank_changes: [
          { option_id: "opt_PROPONENT", before_rank: 1, after_rank: 1, delta: 0 },
          { option_id: "opt_DEVILS_ADVOCATE", before_rank: 2, after_rank: 2, delta: 0 },
        ],
        confidence_changes: [
          { option_id: "opt_PROPONENT", before: 0.71, after: 0.75, delta: 0.04 },
          { option_id: "opt_DEVILS_ADVOCATE", before: 0.59, after: 0.56, delta: -0.03 },
        ],
        impacted_claim_ids: ["claim_pro_1"],
        impacted_option_ids: ["opt_PROPONENT"],
        top_impact_drivers: [
          { source_id: "crux_heterogeneity", target_id: "opt_PROPONENT", contribution: 0.33 },
        ],
      },
    ],
  };
}

// ============================================
// Mock Bundle & Receipt
// ============================================

export function createMockBundle(sessionId: string): ResponseBundle {
  const bundleHash = `sha256-mock-${sessionId.slice(-8)}-bundle`;
  const merkleRoot = `sha256-mock-${sessionId.slice(-8)}-root`;

  return {
    session_id: sessionId,
    created_at: getMockTimestamp(),
    commitment: {
      bundle_hash: bundleHash,
      merkle_root: merkleRoot,
      algorithm: "sha256",
    },
    debate: {
      debate_output: {
        positions: mockPositions,
        synthesis: mockSynthesis,
        decision_support: createMockDecisionSupport(),
        claim_evidence_diagnostics: createMockClaimEvidenceDiagnostics(),
        simulation_model: createMockScenarioSimulationModel(),
      },
    },
    evidence_context: {
      pack: mockEvidencePack,
    },
    display: {
      warnings: [],
      expected_claim_evidence_diagnostics: true,
      expected_scenario_simulator: true,
    },
  };
}

export function createMockReceipt(sessionId: string): CommitReceipt {
  const bundleHash = `sha256-mock-${sessionId.slice(-8)}-bundle`;
  const merkleRoot = `sha256-mock-${sessionId.slice(-8)}-root`;

  return {
    commit_id: `commit-mock-${sessionId.slice(-8)}`,
    leaf_hash: `sha256-mock-${sessionId.slice(-8)}-leaf`,
    bundle_hash: bundleHash,
    merkle_root: merkleRoot,
    timestamp: getMockTimestamp(),
    signature: `mock-signature-${sessionId.slice(-8)}`,
    sth: {
      tree_size: 1024,
      timestamp: getMockTimestamp(),
      root_hash: merkleRoot,
      signature: `mock-sth-sig-${sessionId.slice(-8)}`,
      log_id: "mock-transparency-log",
    },
    inclusion_proof: {
      leaf_index: 1023,
      hashes: [
        `mock-hash-0-${sessionId.slice(-8)}`,
        `mock-hash-1-${sessionId.slice(-8)}`,
        `mock-hash-2-${sessionId.slice(-8)}`,
      ],
      tree_size: 1024,
    },
  };
}

// ============================================
// Mock Inquiry Questions
// ============================================

export const mockInquiryQuestions: InquiryQuestionsResponse = {
  questions: [
    {
      id: "q-scope",
      q_id: "q-scope",
      question: "What is the specific scope of your claim?",
      prompt: "What is the specific scope of your claim?",
      rationale: "Understanding scope helps us target the analysis appropriately.",
      required: true,
      answer_type: "text",
    },
    {
      id: "q-context",
      q_id: "q-context",
      question: "In what context does this claim apply?",
      prompt: "In what context does this claim apply?",
      rationale: "Context matters for evaluating evidence relevance.",
      required: true,
      answer_type: "select",
      allowed_values: ["Academic/Research", "Business/Commercial", "Policy/Government", "Personal/Individual", "General/Universal"],
    },
    {
      id: "q-confidence",
      q_id: "q-confidence",
      question: "What is your current confidence level in this claim?",
      prompt: "What is your current confidence level in this claim?",
      rationale: "Helps calibrate the depth of counter-arguments needed.",
      required: false,
      answer_type: "select",
      allowed_values: ["Very confident", "Somewhat confident", "Uncertain", "Somewhat skeptical", "Very skeptical"],
    },
    {
      id: "q-concerns",
      q_id: "q-concerns",
      question: "What specific concerns or objections have you encountered?",
      prompt: "What specific concerns or objections have you encountered?",
      rationale: "Ensures we address known objections directly.",
      required: false,
      answer_type: "textarea",
    },
  ],
};

// ============================================
// Response Builders
// ============================================

export function createSessionResponse(query: string): CreateSessionResponse {
  return {
    session_id: generateSessionId(query),
    created_at: getMockTimestamp(),
  };
}

/**
 * Create mock tournament result
 */
export function createMockTournament(): TournamentResult {
  return {
    version: "tournament.v1",
    method: "round_robin_small_n",
    rankings: [
      {
        stance_id: "PROPONENT",
        rank: 1,
        wins: 1,
        losses: 0,
        ties: 0,
        win_rate: 1.0,
        total_score: 85.5,
        average_confidence: 0.85,
        confidence_interval: { low: 0.52, high: 0.99 },
        stability: "low",
        sub_scores: {
          coherence: 0.86,
          evidence_grounding: 0.84,
          counterargument_handling: 0.8,
          epistemic_humility: 0.72,
          quality: 0.83,
        },
        evidence_warnings: [],
      },
      {
        stance_id: "DEVILS_ADVOCATE",
        rank: 2,
        wins: 0,
        losses: 1,
        ties: 0,
        win_rate: 0.0,
        total_score: 72.3,
        average_confidence: 0.72,
        confidence_interval: { low: 0.01, high: 0.48 },
        stability: "low",
        sub_scores: {
          coherence: 0.69,
          evidence_grounding: 0.68,
          counterargument_handling: 0.41,
          epistemic_humility: 0.79,
          quality: 0.62,
        },
        evidence_warnings: [],
      },
    ],
    matches: [
      {
        position_a_id: "PROPONENT",
        position_b_id: "DEVILS_ADVOCATE",
        winner: "a",
        rationale: "Position A demonstrates stronger evidence density and clearer causal reasoning.",
        confidence: 0.85,
        judge_metadata: {
          method: "heuristic",
          timestamp: getMockTimestamp(),
          round: 1,
          calibration: "fallback",
          basis: ["evidence quality", "uncertainty handling", "citation coverage"],
        },
      },
    ],
    metadata: {
      timestamp: getMockTimestamp(),
      total_matches: 1,
      positions_count: 2,
      tie_break_order: ["head-to-head", "average confidence", "evidence completeness"],
      min_recommended_matches: 3,
      rank_stability: "sensitive",
      diversity_score: 0.62,
      stance_collapse_risk: "low",
      evidence_strictness_warnings: [],
      robustness_pass: {
        shuffled_pairings_run: false,
        stable: false,
      },
    },
  };
}

/**
 * Create mock multi-round debate rounds
 */
export function createMockRounds(): DebateRound[] {
  return [
    {
      round_number: 1,
      round_type: "position_generation",
      timestamp: getMockTimestamp(),
      model_run_lock: {
        provider: "stub",
        model: "stub-model",
        temperature: 0.7,
        schema_mode: "structured_outputs",
        timestamp: getMockTimestamp(),
      },
      prompt_version: "stance-proponent.v1",
      outputs: [
        {
          stance_id: "PROPONENT",
          output_type: "position",
          output: mockPositions[0],
        },
        {
          stance_id: "DEVILS_ADVOCATE",
          output_type: "position",
          output: mockPositions[1],
        },
      ],
    },
    {
      round_number: 1.5,
      round_type: "critique",
      timestamp: getMockTimestamp(),
      model_run_lock: {
        provider: "stub",
        model: "stub-model",
        temperature: 0.7,
        schema_mode: "structured_outputs",
        timestamp: getMockTimestamp(),
      },
      prompt_version: "critique.v1",
      outputs: [
        {
          stance_id: "DEVILS_ADVOCATE",
          output_type: "critique",
          output: {
            critic_stance_id: "DEVILS_ADVOCATE",
            target_stance_id: "PROPONENT",
            key_criticisms: [
              {
                criticism_id: "crit_1",
                type: "weak_reasoning",
                text: "The meta-analysis may suffer from publication bias.",
                evidence_cited: ["ev-002"],
                uncertainty_note: null,
              },
            ],
          },
        },
      ],
    },
    {
      round_number: 2,
      round_type: "revision",
      timestamp: getMockTimestamp(),
      model_run_lock: {
        provider: "stub",
        model: "stub-model",
        temperature: 0.7,
        schema_mode: "structured_outputs",
        timestamp: getMockTimestamp(),
      },
      prompt_version: "revision.v1",
      outputs: [
        {
          stance_id: "PROPONENT",
          output_type: "revision",
          output: {
            ...mockPositions[0],
            revision_note: "Revised to address publication bias concerns raised in critique.",
          },
        },
      ],
      patches: [
        {
          op: "replace",
          path: "/positions/PROPONENT/revision_note",
          value: "Revised to address publication bias concerns raised in critique.",
        },
      ],
      stop_reason: "max_rounds",
    },
  ];
}

export function createDebateResponse(sessionId: string): DebateRunResponse {
  return {
    bundle: createMockBundle(sessionId),
    receipt: createMockReceipt(sessionId),
  };
}

/**
 * Create debate response with tournament data
 */
export function createDebateResponseWithTournament(sessionId: string): DebateRunResponse {
  const bundle = createMockBundle(sessionId);
  const debateOutput = bundle.debate?.debate_output as Record<string, unknown> | undefined;
  if (debateOutput) {
    debateOutput.tournament = createMockTournament();
  }
  return {
    bundle,
    receipt: createMockReceipt(sessionId),
  };
}

/**
 * Create debate response with multi-round data
 */
export function createDebateResponseWithRounds(sessionId: string): DebateRunResponse {
  const bundle = createMockBundle(sessionId);
  const debateOutput = bundle.debate?.debate_output as Record<string, unknown> | undefined;
  if (debateOutput) {
    debateOutput.rounds = createMockRounds();
  }
  return {
    bundle,
    receipt: createMockReceipt(sessionId),
  };
}
