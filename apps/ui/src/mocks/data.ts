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
    "How much weight to give heterogeneity in meta-analysis?",
    "Are real-world implementation challenges surmountable?",
    "Is the current evidence base sufficient for confident claims?",
  ],
  minimal_answer: "The claim has partial empirical support but with important caveats. Evidence suggests positive effects exist but may be context-dependent and smaller than initial studies suggest.",
  next_questions: [
    "What specific contexts show the strongest effects?",
    "What implementation factors predict success?",
    "Are there identifiable subgroups with different outcomes?",
    "What would a well-powered pre-registered replication look like?",
  ],
};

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
      },
    },
    evidence_context: {
      pack: mockEvidencePack,
    },
    display: {
      warnings: [],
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
      timestamp: Date.parse(getMockTimestamp()),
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

export function createDebateResponse(sessionId: string): DebateRunResponse {
  return {
    bundle: createMockBundle(sessionId),
    receipt: createMockReceipt(sessionId),
  };
}
