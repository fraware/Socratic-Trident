/**
 * Bundle assembly and commitment computation.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recomputeBundleCommitment, formatHashString } from "@trident/verifier/src/bundle.js";
import { runDebate, type DebateInput } from "@trident/debate-engine";
import { buildEvidencePack, flattenEvidencePack, type EvidencePack } from "@trident/evidence-pack";
import { judgeDebateOutput, type JudgeResult } from "@trident/judge";
import type { Bundle } from "@trident/verifier/src/types.js";

/**
 * Load debate output from fixture.
 */
export function loadDebateOutputFixture(): unknown {
  // Load from conformance bundle minimal vector
  const fixturePath = join(
    process.cwd(),
    "../../packages/verifier/test/vectors/conformance_bundle_rb_v1_minimal_0001.json"
  );
  const bundle = JSON.parse(readFileSync(fixturePath, "utf8"));
  return bundle.debate?.debate_output || null;
}

/**
 * Generate debate output using debate-engine.
 * Feature flag: set USE_DEBATE_ENGINE=true to use debate-engine instead of fixture.
 */
export interface DebateOutputWithConfig {
  debateOutput: unknown;
  debateConfig: DebateInput["debate_config"];
  evidencePack: EvidencePack;
  judgeResult?: JudgeResult;
}

export async function generateDebateOutput(
  userQuery: string,
  clarifications: {
    jurisdiction?: string | null;
    time_horizon?: string | null;
    audience?: string | null;
    constraints?: string[];
    definitions?: Array<{ term: string; definition: string }>;
  },
  inquiryAnswers: Array<{ q_id: string; answer: string; source: string }>,
  evidencePackInput?: {
    provided?: Array<{ uri: string; title?: string; snippet?: string }>;
    constraints?: {
      max_provided?: number;
      max_retrieved?: number;
      max_decoy?: number;
    };
  },
  ablationConfig?: {
    num_stances?: number;
    evidence_strictness?: boolean;
    inquiry_gate?: boolean;
    synthesis_style?: "minimal" | "detailed" | "crux_focused";
  }
): Promise<DebateOutputWithConfig> {
  // Build evidence pack first (needed in both fixture and debate-engine modes)
  const evidencePack = await buildEvidencePack({
    query: userQuery,
    constraints: evidencePackInput?.constraints || {
      max_provided: 10,
      max_retrieved: 0, // Disable search retrieval by default
      max_decoy: 0
    },
    provided: evidencePackInput?.provided || []
  });

  const useDebateEngine = process.env.USE_DEBATE_ENGINE === "true";

  if (!useDebateEngine) {
    // Use fixture mode (default)
    const fixturePath = join(
      process.cwd(),
      "../../packages/verifier/test/vectors/conformance_bundle_rb_v1_minimal_0001.json"
    );
    const template = JSON.parse(readFileSync(fixturePath, "utf8"));
    return {
      debateOutput: template.debate?.debate_output || null,
      debateConfig: template.debate?.debate_config || {},
      evidencePack: template.evidence_context?.pack || evidencePack
    };
  }

  // Flatten evidence pack for debate engine (convert EvidenceRef[] to format expected by debate engine)
  const evidencePackRefs = flattenEvidencePack(evidencePack).map((ref) => ({
    evidence_id: ref.evidence_id,
    uri: ref.uri,
    title: ref.title ?? null,
    snippet: ref.snippet ?? null,
    hash_of_content_or_snippet: ref.hash_of_content_or_snippet
  }));

  // Determine personas based on num_stances from ablation config
  const numStances = ablationConfig?.num_stances ?? 2;
  const defaultPersonas = ["PROPONENT", "DEVILS_ADVOCATE"];
  const extendedPersonas = ["PROPONENT", "DEVILS_ADVOCATE", "CAUSAL_ANALYST", "ALTERNATIVE_FRAMING", "RISK_ASSESSOR"];
  const personas = extendedPersonas.slice(0, Math.max(2, Math.min(5, numStances))) as DebateInput["debate_config"]["personas"];

  // Use debate-engine
  const debateInput: DebateInput = {
    user_query: userQuery,
    clarifications: {
      jurisdiction: clarifications.jurisdiction || null,
      time_horizon: clarifications.time_horizon || null,
      audience: clarifications.audience || null,
      constraints: clarifications.constraints || [],
      definitions: clarifications.definitions || [],
      user_stance: null,
      unknowns_acknowledged: []
    },
    debate_config: {
      min_positions: numStances,
      target_positions: numStances,
      personas,
      rounds: 1,
      model_pool: [
        {
          provider: process.env.MODEL_PROVIDER || "stub",
          model: process.env.MODEL_NAME || "stub-model",
          mode: "chat"
        }
      ],
      // Example: assign different providers to different stances
      // stance_provider_map: {
      //   PROPONENT: { provider: "openai", model: "gpt-4o-mini" },
      //   DEVILS_ADVOCATE: { provider: "anthropic", model: "claude-3-5-sonnet-20241022" }
      // },
      time_budget_ms: 8000
    },
    evidence_pack: [], // Legacy: kept empty, use evidence_pack_refs instead
    evidence_pack_refs: evidencePackRefs
  };

  const result = await runDebate(debateInput);

  if (!result.success || !result.output) {
    throw new Error(`Debate engine failed: ${result.error?.error || "Unknown error"}`);
  }

  // MODEL_RUN_LOCK is stored in debate_config.model_run_lock by runDebate
  // Judge the debate output
  let judgeResult: JudgeResult | undefined;
  try {
    judgeResult = await judgeDebateOutput(
      {
        debate_output: result.output,
        evidence_pack: {
          provided: evidencePack.provided.map((e) => ({
            evidence_id: e.evidence_id,
            provenance: e.provenance
          })),
          retrieved: evidencePack.retrieved.map((e) => ({
            evidence_id: e.evidence_id,
            provenance: e.provenance
          })),
          decoy: evidencePack.decoy.map((e) => ({
            evidence_id: e.evidence_id,
            provenance: e.provenance
          }))
        },
        inquiry: {
          questions: [], // Inquiry questions not available in debate engine context
          answers: [] // Inquiry answers not available in debate engine context
        }
      },
      {
        useLLM: process.env.USE_REAL_MODELS === "true",
        modelProvider: process.env.MODEL_PROVIDER || "openai",
        model: process.env.MODEL_NAME || "gpt-4o-mini"
      }
    );
  } catch (error) {
    // Log but don't fail if judging fails
    console.error("Judge evaluation failed:", error);
  }

  const returnValue: DebateOutputWithConfig = {
    debateOutput: result.output,
    debateConfig: debateInput.debate_config, // Includes model_run_lock
    evidencePack
  };

  if (judgeResult) {
    returnValue.judgeResult = judgeResult;
  }

  return returnValue;
}

/**
 * Assemble a ResponseBundle rb.v1 object from session data.
 */
export async function assembleBundle(
  sessionId: string,
  userQuery: string,
  inquiryQuestions: Array<{ q_id: string; text: string; category?: string }>,
  inquiryAnswers: Array<{ q_id: string; answer: string; source: string }>,
  debateOutput: unknown,
  debateConfig?: DebateInput["debate_config"],
  evidencePack?: EvidencePack,
  judgeResult?: JudgeResult
): Promise<Bundle> {
  // Load fixture bundle as template
  const fixturePath = join(
    process.cwd(),
    "../../packages/verifier/test/vectors/conformance_bundle_rb_v1_minimal_0001.json"
  );
  const template = JSON.parse(readFileSync(fixturePath, "utf8")) as Bundle;

  // Assemble bundle with session-specific data
  const bundle: Bundle = {
    ...template,
    bundle_id: `rb_${sessionId.replace("sess_", "").padStart(8, "0")}`,
    bundle_version: "rb.v1",
    query: {
      user_query: userQuery,
      ...(template.query && typeof template.query === "object" && "context" in template.query
        ? { context: template.query.context }
        : {})
    },
    inquiry: {
      questions: inquiryQuestions as unknown,
      answers: inquiryAnswers as unknown
    },
    debate: {
      debate_config: {
        ...(template.debate?.debate_config as Record<string, unknown> || {}),
        // Include MODEL_RUN_LOCK from debateConfig if provided (set by debate-engine)
        ...(debateConfig && typeof debateConfig === "object" && "model_run_lock" in debateConfig && debateConfig.model_run_lock
          ? { model_run_lock: (debateConfig as Record<string, unknown>).model_run_lock }
          : {})
      },
      debate_output: debateOutput
    },
    revision: {
      parent_bundle_hash: null,
      revision_reason: "initial",
      what_changed: [],
      json_patch_rfc6902: []
    } as unknown,
    evidence_context: {
      pack: evidencePack || ((template.evidence_context as { pack?: EvidencePack })?.pack) || {
        provided: [],
        retrieved: [],
        decoy: []
      }
    } as { pack: EvidencePack },
    // Evaluation scores (non-committed: not part of Merkle tree, for analysis only)
    // See packages/judge/README.md for rationale on why /eval/ is non-committed
    eval: judgeResult
      ? {
          judge_scores: judgeResult.scores,
          judge_metadata: judgeResult.judge_metadata
        }
      : undefined
  } as Bundle & { eval?: { judge_scores: JudgeResult["scores"]; judge_metadata: JudgeResult["judge_metadata"] } };

  // Add additional fields that may exist in template but aren't in Bundle type
  if (template.created_at) {
    (bundle as Record<string, unknown>).created_at = new Date().toISOString();
  }
  if (template.session) {
    (bundle as Record<string, unknown>).session = {
      session_id: sessionId,
      client: {
        app: "web_demo",
        build: "1.0.0"
      },
      user_pseudonymous_id: null
    };
  }
  if (template.inquiry && typeof template.inquiry === "object" && "gate" in template.inquiry) {
    (bundle.inquiry as Record<string, unknown>).gate = {
      passed: true,
      required: true,
      failure_reason: null
    };
  }
  if (template.debate && typeof template.debate === "object" && "execution_trace_redactable" in template.debate) {
    (bundle.debate as Record<string, unknown>).execution_trace_redactable = template.debate.execution_trace_redactable;
  }

  return bundle;
}

/**
 * Compute bundle commitment (merkle_root and bundle_hash).
 */
export function computeBundleCommitment(bundle: Bundle): {
  merkleRoot: string;
  bundleHash: string;
} {
  const { merkleRoot, bundleHash: computedBundleHash } = recomputeBundleCommitment(bundle);

  return {
    merkleRoot: formatHashString(merkleRoot),
    bundleHash: formatHashString(computedBundleHash)
  };
}
