/**
 * JSON Schema for Judge scores output.
 */

export const judgeScoresSchema = {
  type: "object",
  required: [
    "evidence_coverage",
    "dissent_quality",
    "steelman_quality",
    "revision_readiness",
    "overall"
  ],
  properties: {
    evidence_coverage: {
      type: "object",
      required: ["score", "rationale", "metrics"],
      properties: {
        score: { type: "number", minimum: 0, maximum: 100 },
        rationale: { type: "string" },
        metrics: {
          type: "object",
          required: [
            "total_claims",
            "claims_with_evidence",
            "claims_with_uncertainty_note",
            "evidence_citation_rate",
            "decoy_citation_rate",
            "decoy_citations"
          ],
          properties: {
            total_claims: { type: "number", minimum: 0 },
            claims_with_evidence: { type: "number", minimum: 0 },
            claims_with_uncertainty_note: { type: "number", minimum: 0 },
            evidence_citation_rate: { type: "number", minimum: 0, maximum: 1 },
            decoy_citation_rate: { type: "number", minimum: 0, maximum: 1 },
            decoy_citations: {
              type: "array",
              items: { type: "string" }
            }
          }
        }
      }
    },
    dissent_quality: {
      type: "object",
      required: ["score", "rationale", "metrics"],
      properties: {
        score: { type: "number", minimum: 0, maximum: 100 },
        rationale: { type: "string" },
        metrics: {
          type: "object",
          required: [
            "num_positions",
            "thesis_divergence_score",
            "counterargument_strength",
            "steelman_quality"
          ],
          properties: {
            num_positions: { type: "number", minimum: 0 },
            thesis_divergence_score: { type: "number", minimum: 0, maximum: 1 },
            counterargument_strength: { type: "number", minimum: 0, maximum: 1 },
            steelman_quality: { type: "number", minimum: 0, maximum: 1 }
          }
        }
      }
    },
    steelman_quality: {
      type: "object",
      required: ["score", "rationale", "metrics"],
      properties: {
        score: { type: "number", minimum: 0, maximum: 100 },
        rationale: { type: "string" },
        metrics: {
          type: "object",
          required: [
            "average_position_steelman_score",
            "best_supporting_evidence_quality",
            "vulnerability_acknowledgment"
          ],
          properties: {
            average_position_steelman_score: { type: "number", minimum: 0, maximum: 1 },
            best_supporting_evidence_quality: { type: "number", minimum: 0, maximum: 1 },
            vulnerability_acknowledgment: { type: "number", minimum: 0, maximum: 1 }
          }
        }
      }
    },
    revision_readiness: {
      type: "object",
      required: ["score", "rationale", "metrics"],
      properties: {
        score: { type: "number", minimum: 0, maximum: 100 },
        rationale: { type: "string" },
        metrics: {
          type: "object",
          required: [
            "positions_with_hinges",
            "hinge_clarity",
            "discriminating_evidence_specified"
          ],
          properties: {
            positions_with_hinges: { type: "number", minimum: 0 },
            hinge_clarity: { type: "number", minimum: 0, maximum: 1 },
            discriminating_evidence_specified: { type: "number", minimum: 0 }
          }
        }
      }
    },
    overall: {
      type: "object",
      required: ["score", "rationale", "weights"],
      properties: {
        score: { type: "number", minimum: 0, maximum: 100 },
        rationale: { type: "string" },
        weights: {
          type: "object",
          required: [
            "evidence_coverage",
            "dissent_quality",
            "steelman_quality",
            "revision_readiness"
          ],
          properties: {
            evidence_coverage: { type: "number", minimum: 0, maximum: 1 },
            dissent_quality: { type: "number", minimum: 0, maximum: 1 },
            steelman_quality: { type: "number", minimum: 0, maximum: 1 },
            revision_readiness: { type: "number", minimum: 0, maximum: 1 }
          }
        }
      }
    }
  }
} as const;
